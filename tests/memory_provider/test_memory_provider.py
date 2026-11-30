import pytest


def test_on_turn_start_budget_floor(provider, plugin):
    provider.on_turn_start(1, "small context", remaining_tokens=100)

    assert provider._remaining_tokens == 100
    assert provider._budget == plugin.BUDGET_FLOOR == 300


@pytest.mark.parametrize("remaining_tokens", [5_000, 10**9])
def test_on_turn_start_budget_ceiling(provider, plugin, remaining_tokens):
    provider.on_turn_start(1, "large context", remaining_tokens=remaining_tokens)

    assert provider._remaining_tokens == remaining_tokens
    assert provider._budget == plugin.BUDGET_CEILING == 2000
    assert provider._budget <= plugin.BUDGET_CEILING


@pytest.mark.parametrize(
    "remaining_tokens", [-100, 0, 1, 100, 749, 750, 3_000, 5_000, 10**9]
)
def test_on_turn_start_budget_always_clamped(provider, plugin, remaining_tokens):
    provider.on_turn_start(1, "varied context", remaining_tokens=remaining_tokens)

    assert plugin.BUDGET_FLOOR <= provider._budget <= plugin.BUDGET_CEILING


def test_on_turn_start_budget_scales_with_remaining_tokens(provider):
    provider.on_turn_start(1, "medium context", remaining_tokens=3_000)

    assert provider._remaining_tokens == 3_000
    assert provider._budget == 1_200


def test_on_turn_start_without_remaining_tokens_keeps_lane_budget(provider):
    provider.initialize("memory-provider-cron-test", platform="cron")
    starting_budget = provider._budget

    provider.on_turn_start(1, "older caller")

    assert provider._remaining_tokens is None
    assert provider._budget == starting_budget


def test_on_turn_start_budget_env_overrides(provider, monkeypatch):
    monkeypatch.setenv("DUCKBRAIN_BUDGET_FLOOR", "333")
    monkeypatch.setenv("DUCKBRAIN_BUDGET_CEILING", "777")

    provider.on_turn_start(1, "small context", remaining_tokens=100)
    assert provider._budget == 333

    provider.on_turn_start(2, "large context", remaining_tokens=10**9)
    assert provider._budget == 777


def test_same_query_changes_only_record_count(provider, monkeypatch):
    items = [
        {"key": f"/ledger/i{index}", "content": "x" * 36}
        for index in range(6)
    ]
    monkeypatch.setattr(
        provider, "_http_json", lambda path, params: {"items": items}
    )
    query = "ledger obligations"

    provider.on_turn_start(1, query, remaining_tokens=100)
    small_pack = provider._build_pack(query)
    provider.on_turn_start(2, query, remaining_tokens=10**9)
    large_pack = provider._build_pack(query)

    def lines(pack, kind):
        return [
            line
            for line in pack.splitlines()
            if line.startswith("- [")
            and ("skills" if line.startswith("- [skills]") else "ledger") == kind
        ]

    small_records = lines(small_pack, "ledger")
    large_records = lines(large_pack, "ledger")
    small_skills = lines(small_pack, "skills")
    large_skills = lines(large_pack, "skills")
    small_tiers = {
        "skills" if line.startswith("- [skills]") else "ledger"
        for line in small_pack.splitlines()
        if line.startswith("- [")
    }
    large_tiers = {
        "skills" if line.startswith("- [skills]") else "ledger"
        for line in large_pack.splitlines()
        if line.startswith("- [")
    }

    assert len(small_records) < len(large_records)
    assert small_records == large_records[: len(small_records)]
    assert small_skills == large_skills == ["- [skills] test-skill"]
    assert small_tiers == large_tiers == {"ledger", "skills"}
