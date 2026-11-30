"""Thread-tier identity from the Hermes session record (DF-2026-24).

The provider is handed a session id, not the chat and thread it belongs to, so
the thread tier joins ``<hermes_home>/state.db`` read-only for those ids. The
join is guarded: a missing, locked, raising or blank record degrades the pack to
global/project only. HTTP and receipts are mocked here, and the record source is
stubbed with dicts — no socket is opened and no real sqlite database is read.
"""

GLOBAL = "memory-provider-test"


def _capture_writes(monkeypatch, provider):
    writes = []

    def record(receipt):
        writes.append(receipt)
        return True

    monkeypatch.setattr(provider, "_post_receipt", record)
    return writes


def _fake_http(monkeypatch, provider):
    calls = []

    def read(path, params):
        namespace = params["namespace"]
        calls.append(namespace)
        return {
            "items": [
                {"key": f"/{namespace}/record-0", "content": f"{namespace} body"}
            ]
        }

    monkeypatch.setattr(provider, "_http_json", read)
    return calls


def _stub_records(monkeypatch, provider, records):
    calls = []

    def read(session_id):
        calls.append(session_id)
        record = records.get(session_id)
        return dict(record) if record is not None else None

    monkeypatch.setattr(provider, "_read_session_record", read)
    return calls


def _thread_namespaces(calls):
    return [namespace for namespace in calls if namespace.startswith("thread-")]


def _only_thread_namespace(calls):
    namespaces = _thread_namespaces(calls)
    assert len(namespaces) == 1, f"expected exactly one thread fetch, got {calls}"
    return namespaces[0]


def _thread_block(pack, namespace):
    start = pack.index(
        f'<duckbrain-recall scope="thread" namespace="{namespace}"'
    )
    end = pack.index("\n</duckbrain-recall>", start) + len("\n</duckbrain-recall>")
    return pack[start:end]


def test_thread_tier_from_session_record(provider, monkeypatch):
    """Different (chat, thread) pairs differ; an equal pair is identical (AC2)."""
    records = {
        "session-a": {"chat_id": "chat-a", "thread_id": "thread-1"},
        "session-b": {"chat_id": "chat-a", "thread_id": "thread-2"},
        "session-control": {"chat_id": "chat-a", "thread_id": "thread-1"},
    }
    reader = _stub_records(monkeypatch, provider, records)
    http_calls = _fake_http(monkeypatch, provider)
    writes = _capture_writes(monkeypatch, provider)

    provider.initialize("session-a", platform="interactive")
    pack_a = provider._build_pack("thread identity")
    namespace_a = _only_thread_namespace(http_calls)
    assert namespace_a == "thread-chat-a-thread-1"
    assert 'scope="thread"' in pack_a
    assert f'namespace="{namespace_a}"' in pack_a
    assert f"/{namespace_a}/record-0" in _thread_block(pack_a, namespace_a)

    http_calls.clear()
    provider.initialize("session-b", platform="interactive")
    pack_b = provider._build_pack("thread identity")
    namespace_b = _only_thread_namespace(http_calls)
    assert namespace_b == "thread-chat-a-thread-2"
    assert namespace_b != namespace_a, "a different thread must be a different tier"
    assert f'namespace="{namespace_b}"' in _thread_block(pack_b, namespace_b)

    http_calls.clear()
    provider.initialize("session-control", platform="interactive")
    pack_control = provider._build_pack("thread identity")
    namespace_control = _only_thread_namespace(http_calls)
    assert namespace_control == namespace_a, "identical ids must resolve identically"
    assert _thread_block(pack_control, namespace_control) == _thread_block(
        pack_a, namespace_a
    )

    assert reader == ["session-a", "session-b", "session-control"]
    assert len(writes) == 3, "one receipt per build is unchanged"


def test_missing_session_record_global_only(provider, plugin, monkeypatch):
    """No record, a blank record or a raising reader yields the global-only pack (AC1)."""
    monkeypatch.setattr(plugin, "_match_skills", lambda query: [])
    calls = []
    global_items = [
        {"key": "/global/a", "content": "alpha"},
        {"key": "/global/b", "content": "beta"},
    ]

    def read(path, params):
        calls.append(params["namespace"])
        return {"items": list(global_items)}

    monkeypatch.setattr(provider, "_http_json", read)
    _capture_writes(monkeypatch, provider)
    expected = (
        f'<duckbrain-recall namespace="{GLOBAL}" records="2">\n'
        "- [/global/a] alpha\n"
        "- [/global/b] beta\n"
        "</duckbrain-recall>"
    )

    records = {"blank-session": {"chat_id": None, "thread_id": "   "}}
    _stub_records(monkeypatch, provider, records)

    provider.initialize("missing-session", platform="interactive")
    assert provider.resolve_thread_identity() is None
    missing_pack = provider._build_pack("missing record")
    assert missing_pack == expected
    assert provider._thread_namespace() is None

    provider.initialize("blank-session", platform="interactive")
    assert provider.resolve_thread_identity() is None
    blank_pack = provider._build_pack("blank record")
    assert blank_pack == expected

    def raising_reader(session_id):
        calls.append(f"reader:{session_id}")
        raise RuntimeError("state.db is locked")

    monkeypatch.setattr(provider, "_read_session_record", raising_reader)
    provider.initialize("raising-session", platform="interactive")
    raised_pack = provider._build_pack("raising record")
    assert raised_pack == expected, "a guard must fail open, never replace the pack"

    assert not _thread_namespaces(
        [call for call in calls if not str(call).startswith("reader:")]
    ), "a missing identity must not issue a thread lookup"
    assert [call for call in calls if str(call).startswith("reader:")] == [
        "reader:raising-session"
    ]


def test_session_switch_reset_vs_resume(provider, monkeypatch):
    """reset drops the identity; resume rebinds and recovers the same thread (AC3)."""
    records = {
        "session-old": {"chat_id": "chat-a", "thread_id": "thread-1"},
        "session-reset": {"chat_id": "chat-b", "thread_id": "thread-2"},
        # A new session in the same chat/thread must recover the same tier.
        "session-resume": {"chat_id": "chat-a", "thread_id": "thread-1"},
    }
    reader = _stub_records(monkeypatch, provider, records)
    http_calls = _fake_http(monkeypatch, provider)
    _capture_writes(monkeypatch, provider)
    query = "session switch"

    provider.initialize("session-old", platform="interactive")
    old_pack = provider._build_pack(query)
    old_namespace = _only_thread_namespace(http_calls)
    assert old_namespace == "thread-chat-a-thread-1"

    # reset=True: genuinely new conversation. The old memo is dropped and the
    # new record is resolved lazily by the next build, never carried over.
    reader.clear()
    provider.on_session_switch("session-reset", parent_session_id="session-old",
                               reset=True)
    assert reader == [], "reset must not reuse or eagerly re-read the old identity"

    http_calls.clear()
    reset_pack = provider._build_pack(query)
    reset_namespace = _only_thread_namespace(http_calls)
    assert reader == ["session-reset"]
    assert reset_namespace != old_namespace
    assert f'namespace="{reset_namespace}"' in reset_pack
    assert old_namespace not in reset_pack

    # reset=False: resume/branch. Rebind eagerly to the new session id, read its
    # own record, and recover the same thread tier without another query.
    reader.clear()
    provider.on_session_switch("session-resume", parent_session_id="session-old",
                               reset=False)
    assert reader == ["session-resume"], "resume must rebind to the new session"

    http_calls.clear()
    resume_pack = provider._build_pack(query)
    resume_namespace = _only_thread_namespace(http_calls)
    assert reader == ["session-resume"], "the switch-bound identity is memoized"
    assert resume_namespace == old_namespace
    assert resume_pack == old_pack
