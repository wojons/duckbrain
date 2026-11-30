"""Hermetic loader for the DuckBrain Hermes memory provider plugin."""

from dataclasses import dataclass
import importlib.util
from pathlib import Path
import sys
from types import ModuleType

import pytest


class MemoryProvider:
    """Minimal stand-in for the optional Hermes base class."""


@dataclass(frozen=True)
class RecallStatus:
    provider_label: str
    count: int
    glyph: str = "🧠"


def _install_hermes_stub() -> None:
    agent = ModuleType("agent")
    agent.__path__ = []
    memory_provider = ModuleType("agent.memory_provider")
    memory_provider.MemoryProvider = MemoryProvider
    memory_provider.RecallStatus = RecallStatus
    agent.memory_provider = memory_provider
    sys.modules["agent"] = agent
    sys.modules["agent.memory_provider"] = memory_provider


def _load_plugin():
    _install_hermes_stub()
    plugin_path = (
        Path(__file__).resolve().parents[2]
        / "plugins"
        / "hermes-memory-provider"
        / "__init__.py"
    )
    spec = importlib.util.spec_from_file_location(
        "duckbrain_memory_provider_under_test", plugin_path
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def pytest_terminal_summary(terminalreporter):
    # The row gate uses -q but requires these case names in its real output.
    required_cases = (
        "test_on_turn_start_budget_floor",
        "test_on_turn_start_budget_ceiling",
        # DF-2026-27: the receipt path must be visible in the gate output.
        "test_receipt_injected",
        "test_receipt_empty",
        "test_receipt_provider_down",
        "test_receipt_one_per_turn",
        # DF-2026-23: tiering and its byte-identity guarantees.
        "test_two_tiers_disjoint_keys_same_pack",
        "test_removing_thread_leaves_global_byte_identical",
        "test_no_scoped_tiers_pack_equals_legacy_global_only",
        "test_scoped_tier_honors_its_own_budget",
        # DF-2026-24: session-record identity and switch semantics.
        "test_thread_tier_from_session_record",
        "test_missing_session_record_global_only",
        "test_session_switch_reset_vs_resume",
    )
    for report in terminalreporter.getreports("passed"):
        if any(case in report.nodeid for case in required_cases):
            terminalreporter.write_line(f"PASSED {report.nodeid}")


@pytest.fixture
def plugin():
    return _load_plugin()


@pytest.fixture
def provider(plugin, monkeypatch, tmp_path):
    # Isolate cwd: _resolve_project_namespace() falls back to basename(cwd),
    # so a test running from a directory whose basename exists under
    # ~/duckbrain/namespaces/ (e.g. /home/kara/duckbrain itself) silently
    # gains a project tier and breaks the single-scope expectations of the
    # DF-2026-26/27 tests (measured: 2 _http_json calls in
    # test_receipt_provider_down, interleaved records in
    # test_same_query_changes_only_record_count). A pytest temp dir never
    # resolves as a project namespace.
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("DUCKBRAIN_BUDGET_FLOOR", raising=False)
    monkeypatch.delenv("DUCKBRAIN_BUDGET_CEILING", raising=False)
    # Never let an ambient override point a test at the real Hermes store.
    monkeypatch.delenv("DUCKBRAIN_STATE_DB", raising=False)
    for name in (
        "DUCKBRAIN_PROJECT_NAMESPACE",
        "DUCKBRAIN_PROJECT_TIER_BUDGET",
        "DUCKBRAIN_THREAD_TIER_BUDGET",
    ):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("DUCKBRAIN_NAMESPACE", "memory-provider-test")
    monkeypatch.setattr(plugin, "_match_skills", lambda query: ["test-skill"])
    instance = plugin.DuckBrainMemoryProvider()
    instance._token = "test-token"
    instance.initialize("memory-provider-test", platform="interactive")
    return instance
