"""Injection receipts: one durable record per pack build (DF-2026-27).

The pack used to be opaque — a text block plus an in-process counter — so a
thin tier and a broken lookup were indistinguishable and nothing survived the
process. These tests pin the receipt contract: one per build, carrying the
session, scope, injected key list, character cost, budget left, and a reason
when nothing was injected. HTTP is mocked at the provider's own helpers; no
socket is ever opened.
"""

import json
import urllib.request


def _items(count=2):
    return [
        {"key": f"/ledger/record-{index}", "content": f"body {index}"}
        for index in range(count)
    ]


def _capture_writes(monkeypatch, provider):
    """Replace the POST helper so receipt writes are recorded, never sent."""
    writes = []
    monkeypatch.setattr(
        provider,
        "_post_receipt",
        lambda receipt: writes.append(receipt) or True,
    )
    return writes


def test_receipt_injected(provider, monkeypatch):
    monkeypatch.setattr(
        provider, "_http_json", lambda path, params: {"items": _items(2)}
    )
    writes = _capture_writes(monkeypatch, provider)
    provider.on_turn_start(1, "ledger obligations", remaining_tokens=3_000)
    budget = provider._budget

    pack = provider._build_pack("ledger obligations")

    assert pack, "a non-empty result must still produce a pack"
    assert len(writes) == 1, "exactly one receipt per pack build"
    receipt = writes[0]
    assert receipt["key"].startswith("/receipts/memory-provider-test/")
    assert receipt["key"].count("/") == 4, "key is /receipts/<ns>/<session>/<stamp>"
    assert receipt["session"] == "memory-provider-test"
    assert receipt["scope"] == "memory-provider-test"
    assert receipt["records"] == 2
    assert receipt["keys"] == ["/ledger/record-0", "/ledger/record-1"]
    assert receipt["characters_used"] == len(pack)
    assert receipt["budget_remaining"] == budget - len(pack)
    assert receipt["reason"] == ""
    body = json.loads(receipt["content"])
    assert body["keys"] == receipt["keys"]
    assert body["records"] == 2
    assert body["scope"] == "memory-provider-test"

    status = provider.recall_status()
    assert status is not None
    assert status.provider_label == "duckbrain"
    assert status.count == 2


def test_receipt_empty(provider, plugin, monkeypatch):
    monkeypatch.setattr(provider, "_http_json", lambda path, params: {"items": []})
    monkeypatch.setattr(plugin, "_match_skills", lambda query: [])
    writes = _capture_writes(monkeypatch, provider)

    pack = provider._build_pack("zzzznothinglikethis")

    assert pack == ""
    assert len(writes) == 1
    receipt = writes[0]
    assert receipt["records"] == 0
    assert receipt["keys"] == []
    assert receipt["reason"] == "no-records-returned", (
        "absence must be a recorded fact, with a cause"
    )
    assert json.loads(receipt["content"])["reason"] == "no-records-returned"
    assert provider.recall_status().count == 0


def test_receipt_provider_down(provider, monkeypatch):
    real_post = provider._post_receipt
    calls = {"n": 0}

    def read_helper(path, params):
        calls["n"] += 1
        return None  # the real helper's fail-open answer

    monkeypatch.setattr(provider, "_http_json", read_helper)
    writes = _capture_writes(monkeypatch, provider)

    pack = provider._build_pack("ledger obligations")

    assert pack == "", "a down provider yields no pack and must not raise"
    assert calls["n"] == 1
    assert len(writes) == 1, "the attempt is recorded exactly once"
    assert writes[0]["reason"] == "provider-down"
    assert writes[0]["records"] == 0
    assert provider.recall_status().count == 0

    # A failed durable write must fail open: counted, swallowed, never raised.
    failures_before = provider._fail_count

    def dead_end(*args, **kwargs):
        raise OSError("connection refused")

    monkeypatch.setattr(urllib.request, "urlopen", dead_end)
    monkeypatch.setattr(provider, "_post_receipt", real_post)
    assert provider._post_receipt(writes[0]) is False
    assert provider._fail_count == failures_before + 1


def test_receipt_post_payload_matches_api_contract(provider, monkeypatch):
    """The POST body must satisfy POST /api/memories' schema, not just our mocks.

    key starts with "/", domain is a DomainEnum value, content is a non-empty
    string — the three server-side requirements a mocked _post_receipt would
    otherwise never exercise. urlopen is faked, so no socket is opened.
    """

    class _FakeResponse:
        status = 201

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return b'{"key": "/receipts/ok"}'

    captured = {}

    def fake_urlopen(req, timeout=None):
        captured["url"] = req.get_full_url()
        captured["body"] = json.loads(req.data.decode("utf-8"))
        captured["headers"] = {k.lower(): v for k, v in req.headers.items()}
        captured["timeout"] = timeout
        return _FakeResponse()

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(
        provider, "_http_json", lambda path, params: {"items": _items(1)}
    )

    provider._build_pack("ledger obligations")

    assert captured["url"].split("?")[0].endswith("/api/memories")
    assert "namespace=memory-provider-test" in captured["url"]
    body = captured["body"]
    assert body["key"].startswith("/receipts/memory-provider-test/")
    assert body["domain"] == "event"
    assert isinstance(body["content"], str) and body["content"]
    assert json.loads(body["content"])["keys"] == ["/ledger/record-0"]
    assert captured["headers"].get("x-api-key") == "test-token"
    assert captured["headers"].get("content-type") == "application/json"
    assert captured["timeout"] is not None and captured["timeout"] <= 3.0


def test_receipt_one_per_turn(provider, monkeypatch):
    monkeypatch.setattr(
        provider, "_http_json", lambda path, params: {"items": _items(3)}
    )
    writes = _capture_writes(monkeypatch, provider)
    query = "ledger obligations"

    provider.queue_prefetch(query)
    provider.shutdown()  # joins the build thread => turn 1 is complete
    assert len(writes) == 1, "one build, one receipt"

    # Cache hits are the same turn: they must never write a second receipt.
    for _ in range(3):
        provider.prefetch(query)
    provider.prefetch("a query that was never built")
    provider.queue_prefetch("")  # no query => no build at all
    assert len(writes) == 1, "cache hits and empty queries must not add receipts"
    assert provider.recall_status().count == 3

    # A genuinely new build is a second turn, so it gets exactly one receipt.
    provider.queue_prefetch(query)
    provider.shutdown()
    assert len(writes) == 2
    assert writes[0]["key"].startswith("/receipts/")
    assert writes[1]["key"].startswith("/receipts/")
