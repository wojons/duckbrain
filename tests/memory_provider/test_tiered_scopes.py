"""Tiered recall scopes: global, project and thread in one prefetch (DF-2026-23).

The global tier is the historical namespace and must stay byte-identical. The
project and thread tiers are independent namespaces with independent character
envelopes; each non-empty tier becomes its own block in the same pack, while the
receipt contract stays one durable write per build.

HTTP is mocked at the provider's helpers and receipt POSTs are captured, so no
socket is bound or opened.
"""

GLOBAL = "memory-provider-test"
PROJECT = "memory-provider-project"
THREAD_NAMESPACE = "thread-t1"


def _items(prefix, count=1):
    return [
        {"key": f"/{prefix}/record-{index}", "content": f"{prefix} body {index}"}
        for index in range(count)
    ]


def _capture_writes(monkeypatch, provider):
    writes = []
    monkeypatch.setattr(
        provider,
        "_post_receipt",
        lambda receipt: writes.append(receipt) or True,
    )
    return writes


def _fake_http(monkeypatch, provider, mapping):
    calls = []

    def read(path, params):
        calls.append(params["namespace"])
        return {"items": list(mapping.get(params["namespace"], []))}

    monkeypatch.setattr(provider, "_http_json", read)
    return calls


def _global_block(pack):
    start = pack.index(f'<duckbrain-recall namespace="{GLOBAL}"')
    end = pack.index("\n</duckbrain-recall>", start) + len("\n</duckbrain-recall>")
    return pack[start:end]


def test_two_tiers_disjoint_keys_same_pack(provider, monkeypatch):
    provider._budget = 1_200
    provider._project_namespace = PROJECT
    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: "t1")
    calls = _fake_http(monkeypatch, provider, {
        GLOBAL: _items("global", 1),
        PROJECT: _items("project", 2),
        THREAD_NAMESPACE: _items("thread", 2),
    })
    writes = _capture_writes(monkeypatch, provider)

    pack = provider._build_pack("tiered scope contract")

    assert calls == [GLOBAL, PROJECT, THREAD_NAMESPACE]
    assert pack.count("<duckbrain-recall ") == 3
    assert f'<duckbrain-recall namespace="{GLOBAL}"' in pack
    assert f'scope="project" namespace="{PROJECT}"' in pack
    assert f'scope="thread" namespace="{THREAD_NAMESPACE}"' in pack
    for key in (
        "/global/record-0",
        "/project/record-0",
        "/project/record-1",
        "/thread/record-0",
        "/thread/record-1",
    ):
        assert pack.count(key) == 1
    assert len(writes) == 1, "tiers still produce exactly one receipt per build"
    assert writes[0]["keys"] == [
        "/global/record-0",
        "/project/record-0",
        "/project/record-1",
        "/thread/record-0",
        "/thread/record-1",
    ]


def test_removing_thread_leaves_global_byte_identical(provider, monkeypatch):
    provider._budget = 1_200
    provider._project_namespace = PROJECT
    _fake_http(monkeypatch, provider, {
        GLOBAL: _items("global", 2),
        PROJECT: _items("project", 2),
        THREAD_NAMESPACE: _items("thread", 2),
    })
    _capture_writes(monkeypatch, provider)

    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: "t1")
    with_thread = provider._build_pack("global identity")

    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: None)
    without_thread = provider._build_pack("global identity")

    assert f'scope="thread" namespace="{THREAD_NAMESPACE}"' in with_thread
    assert "scope=\"thread\"" not in without_thread
    assert _global_block(with_thread) == _global_block(without_thread)
    assert with_thread.startswith(_global_block(without_thread))


def test_no_scoped_tiers_pack_equals_legacy_global_only(provider, monkeypatch):
    provider._budget = 1_200
    provider._project_namespace = None
    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: None)
    global_items = [
        {"key": "/global/a", "content": "alpha"},
        {"key": "/global/b", "content": "beta"},
    ]
    _fake_http(monkeypatch, provider, {GLOBAL: global_items})
    _capture_writes(monkeypatch, provider)
    expected = (
        f'<duckbrain-recall namespace="{GLOBAL}" records="3">\n'
        "- [/global/a] alpha\n"
        "- [/global/b] beta\n"
        "- [skills] test-skill\n"
        "</duckbrain-recall>"
    )

    pack_without_scopes = provider._build_pack("legacy pack")

    assert pack_without_scopes == expected

    # Scoped tiers can also be available but return nothing: an empty tier must
    # add no block and leave the legacy global-only pack byte-identical.
    provider._project_namespace = PROJECT
    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: "empty")
    _fake_http(monkeypatch, provider, {
        GLOBAL: global_items,
        PROJECT: [],
        "thread-empty": [],
    })

    assert provider._build_pack("legacy pack") == expected


def test_scoped_tier_honors_its_own_budget(provider, plugin, monkeypatch):
    provider._budget = 1_200
    provider._project_namespace = PROJECT
    monkeypatch.setattr(plugin, "_match_skills", lambda query: [])
    monkeypatch.setattr(provider, "resolve_thread_identity", lambda: None)
    long_items = [
        {"key": f"/project/record-{index}", "content": "x" * 180}
        for index in range(2)
    ]
    _fake_http(monkeypatch, provider, {GLOBAL: [], PROJECT: long_items})
    _capture_writes(monkeypatch, provider)

    assert provider._tier_budget("project") == 300
    assert provider._tier_budget("thread") == 300
    first_pack = provider._build_pack("budgeted project tier")
    assert "/project/record-0" in first_pack
    assert "/project/record-1" not in first_pack

    monkeypatch.setenv("DUCKBRAIN_PROJECT_TIER_BUDGET", "777")
    assert provider._tier_budget("project") == 777
    assert provider._tier_budget("thread") == 300, "project override is isolated"
    second_pack = provider._build_pack("budgeted project tier")
    assert "/project/record-0" in second_pack
    assert "/project/record-1" in second_pack


def test_project_namespace_requires_a_distinct_scope(provider, monkeypatch):
    monkeypatch.setenv("DUCKBRAIN_PROJECT_NAMESPACE", PROJECT)
    provider.initialize("project-scope-test", platform="interactive")
    assert provider._project_namespace == PROJECT

    monkeypatch.setenv("DUCKBRAIN_PROJECT_NAMESPACE", GLOBAL)
    provider.initialize("project-scope-test", platform="interactive")
    assert provider._project_namespace is None


def test_thread_identity_absent_without_session_record(provider):
    assert provider.resolve_thread_identity() is None
    assert provider._thread_namespace() is None
