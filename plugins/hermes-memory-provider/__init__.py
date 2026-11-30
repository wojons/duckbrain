"""DuckBrain memory provider for Hermes.

Why this exists: DuckBrain held the fleet's ledger but was reachable only through
MCP tools, so nothing ever recalled it automatically — every session answered
from the injected MEMORY.md and the ledger was write-only in practice
(~/.hermes/config.yaml had no memory provider at all).

This provider makes the ledger an automatic channel:

  * prefetch()      — a bounded recall pack for the upcoming turn
  * on_turn_start() — derives the pack budget from the turn's remaining tokens
  * on_pre_compress() — the pack survives context compaction instead of being
                        discarded with the transcript
  * system_prompt_block() — one line so the model knows the ledger is live
  * recall_status() — what the last pack actually injected

Design rules, all deliberate:
  * FAIL OPEN. Every network call is bounded and every exception returns "".
    A dead or slow DuckBrain must never block or break a turn.
  * NO WRITES — WITH ONE NARROW EXCEPTION: injection receipts. Durable USER
    writes still belong to the foreman/cron sync, not to chat turns; a
    per-turn user-content writer is what produced 16k junk namespaces. What
    a turn DOES write is one observability record of what it read
    (/receipts/... — key list, character cost, budget left, or the reason the
    pack was empty). That record is the difference between "a thin tier" and
    "a broken lookup": without it the pack is opaque, and the owner cannot
    answer "which memories did you load, and why" except by re-running the
    query by hand.
  * BOUNDED. The pack uses at most 10% of the estimated remaining context,
    clamped to BUDGET_FLOOR/BUDGET_CEILING (defaults 300/2000 chars, runtime
    overrides DUCKBRAIN_BUDGET_FLOOR/DUCKBRAIN_BUDGET_CEILING), with a prefix
    guarantee. A pack which spills its cap silently loses the middle records.
  * NO NEW TOOLS. The duckbrain MCP server already exposes the tool surface.
"""

from __future__ import annotations

import glob
import json
import logging
import os
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

from agent.memory_provider import MemoryProvider

try:  # Hermes >= the recall-status contract; older builds simply have no status
    from agent.memory_provider import RecallStatus
except ImportError:  # pragma: no cover - depends on the installed Hermes
    RecallStatus = None  # type: ignore[assignment]

log = logging.getLogger(__name__)

DEFAULT_URL = os.environ.get("DUCKBRAIN_URL", "http://127.0.0.1:3000")
# ---------------------------------------------------------------------------
# Skill index — the same automatic path as recall, on purpose.
# Reason: measured 2026-10-28, 714 tool calls in one session were 92% build and
# 0.7% skill_view. Looking things up only happens if it is not a decision, so
# prefetch surfaces matching skills next to matching records.
# ---------------------------------------------------------------------------
SKILL_ROOTS = [os.path.expanduser("~/coding-hermes-skills"),
               os.path.expanduser("~/.hermes/skills")]
_SKILL_INDEX: List[tuple] = []
_STOP = set(("a an the and or for to of in on with without from by is are was were be been this that "
             "these those it its as at into over under how what why when which who do does did can could "
             "should would will not no yes my your our their his her them us we you i me please just about "
             "using use build make get set new add fix").split())


def _load_skill_index() -> List[tuple]:
    """(name, description, tokens) for every SKILL.md; frontmatter only, read once."""
    out = []
    for root in SKILL_ROOTS:
        try:
            entries = os.listdir(root)
        except Exception:
            continue
        for entry in entries:
            f = os.path.join(root, entry, "SKILL.md")
            if not os.path.isfile(f):
                continue
            try:
                head = open(f, errors="replace").read(2000)
            except Exception:
                continue
            m = re.search(r"^description:\s*(.+)$", head, re.M)
            desc = (m.group(1).strip().strip('"\'') if m else "")
            toks = set(re.findall(r"[a-z0-9]+", (entry + " " + desc).lower()))
            out.append((entry, desc, toks))
    return out


def _match_skills(query: str, limit: int = 3) -> List[str]:
    global _SKILL_INDEX
    if not _SKILL_INDEX:
        try:
            _SKILL_INDEX = _load_skill_index()
        except Exception:
            return []
    q = {w for w in re.findall(r"[a-z0-9]+", (query or "").lower())
         if len(w) > 2 and w not in _STOP}
    if not q:
        return []
    scored = []
    for name, _desc, toks in _SKILL_INDEX:
        hit = len(q & toks)
        if hit:
            bonus = 2 if any(w in name.lower() for w in q) else 0
            scored.append((hit + bonus, name))
    scored.sort(reverse=True)
    seen, out = set(), []
    for _s, name in scored:
        if name in seen:
            continue
        seen.add(name); out.append(name)
        if len(out) >= limit:
            break
    return out


DEFAULT_NAMESPACE = os.environ.get("DUCKBRAIN_NAMESPACE", "hermes-memory")
HTTP_TIMEOUT = float(os.environ.get("DUCKBRAIN_TIMEOUT", "6.0"))
PACK_BUDGET = int(os.environ.get("DUCKBRAIN_PACK_BUDGET", "1200"))
RECORDS = int(os.environ.get("DUCKBRAIN_RECORDS", "6"))
BUDGET_FLOOR = 300
BUDGET_CEILING = 2000
CACHE_TTL = float(os.environ.get("DUCKBRAIN_CACHE_TTL", "90"))

# The session-record join is a convenience, not a dependency: one short,
# read-only open against Hermes' local state.db. It is deliberately not
# configurable beyond the path — a slow or locked store must fail open in about
# a second, not inherit the six-second recall timeout.
SESSION_DB_TIMEOUT = 1.0
SESSION_RECORD_QUERY = "SELECT chat_id, chat_type, thread_id FROM sessions WHERE id = ?"

# ---------------------------------------------------------------------------
# Tiered recall scopes — one prefetch, three possible layers.
# ---------------------------------------------------------------------------
# The global tier is the historical single namespace and keeps its historical
# block format byte-for-byte. The project tier is a second namespace, resolved
# only when it differs from the global one. The thread tier resolves its
# identity from the session record in Hermes' state.db (DF-2026-24); an absent
# or guarded record simply means the tier is absent for that turn.
TIER_GLOBAL = "global"
TIER_PROJECT = "project"
TIER_THREAD = "thread"

# Explicit tags for the two scoped tiers plus the generic fallback used by any
# future tier. The global tag deliberately has no scope attribute: adding one
# when another tier is present would make the global block depend on its
# neighbours and break the byte-identity guarantee (AC3/AC4).
PROJECT_BLOCK_TAG = (
    '<duckbrain-recall scope="project" namespace="{namespace}" records="{records}">'
)
THREAD_BLOCK_TAG = (
    '<duckbrain-recall scope="thread" namespace="{namespace}" records="{records}">'
)
SCOPED_BLOCK_TAG = (
    '<duckbrain-recall scope="{scope}" namespace="{namespace}" records="{records}">'
)
_TIER_BLOCK_TAGS = {
    TIER_PROJECT: PROJECT_BLOCK_TAG,
    TIER_THREAD: THREAD_BLOCK_TAG,
}
_TIER_BUDGET_ENVS = {
    TIER_PROJECT: "DUCKBRAIN_PROJECT_TIER_BUDGET",
    TIER_THREAD: "DUCKBRAIN_THREAD_TIER_BUDGET",
}
TIER_BUDGET_FLOOR = 100
TIER_BUDGET_CEILING = 400

# ---------------------------------------------------------------------------
# Injection receipts — the one durable write this module makes.
# ---------------------------------------------------------------------------
# The pack is otherwise opaque: prefetch() returns a text block and bumps an
# in-process counter, so a thin tier and a broken lookup look identical from
# outside and nothing survives the process. Each pack build therefore writes
# exactly one receipt:
#
#   key      /receipts/<namespace>/<session-id>/<utc-timestamp>
#   domain   "event"  (one of the server's DomainEnum values)
#   content  a JSON string — see _record_receipt for the fields
#
# Exactly one per build, never inside prefetch(): a cache hit is not a new
# turn, and two receipts for one turn would double-count the same injection.
RECEIPT_PREFIX = "/receipts"
RECEIPT_DOMAIN = "event"
RECEIPT_TIMEOUT = float(os.environ.get("DUCKBRAIN_RECEIPT_TIMEOUT", "3.0"))
# A receipt must never be the thing that slows a turn down, so it is capped
# below the recall timeout even when the operator raised the latter.
RECEIPT_TIMEOUT_MAX = 3.0


def _safe_segment(value: str) -> str:
    """One path segment of a receipt key: no slashes, no surprises."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", value or "").strip("-.")
    return cleaned[:80] or "unknown"


def _utc_stamp() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _thread_identity_from_record(record: Optional[Dict[str, Any]]) -> Optional[str]:
    """Compose a thread-tier identity from one session record.

    Both ids are kept because a chat can contain several threads: using the
    chat alone would collapse them into one tier, and using the session id
    would make every turn its own tier. Blank parts are dropped, so a
    chat-only session still gets a stable tier keyed on its chat.
    """
    if not isinstance(record, dict):
        return None
    parts: List[str] = []
    for field in ("chat_id", "thread_id"):
        value = record.get(field)
        if value is None:
            continue
        text = str(value).strip()
        if text:
            parts.append(text)
    return ":".join(parts) or None


def _budget_bounds() -> tuple:
    """Resolve limits at call time so runtime env overrides take effect."""
    return (
        int(os.environ.get("DUCKBRAIN_BUDGET_FLOOR", str(BUDGET_FLOOR))),
        int(os.environ.get("DUCKBRAIN_BUDGET_CEILING", str(BUDGET_CEILING))),
    )


def _budget_for_remaining_tokens(remaining_tokens: int) -> int:
    """Use at most 10% of the estimated remaining chars, always clamped."""
    floor, ceiling = _budget_bounds()
    derived = remaining_tokens * 4 // 10
    return max(floor, min(ceiling, derived))


def _find_token() -> Optional[str]:
    """Token discovery: explicit env, then the hermes token, then newest token file."""
    tok = os.environ.get("DUCKBRAIN_TOKEN")
    if tok:
        return tok.strip()
    home = os.path.expanduser("~")
    for name in ("hermes.token", "master.token"):
        p = os.path.join(home, ".duckbrain", name)
        if os.path.exists(p):
            try:
                return open(p).read().strip()
            except OSError:
                pass
    cands = sorted(glob.glob(os.path.join(home, ".duckbrain", "*.token")), key=os.path.getmtime)
    if not cands:
        return None
    try:
        return open(cands[-1]).read().strip()
    except OSError:
        return None


# ---------------------------------------------------------------------------
# Availability probe — bounded, retried, and honest about "slow" vs "dead".
# ---------------------------------------------------------------------------
# /health is NOT a cheap endpoint on DuckBrain: it runs a live embedding probe
# (30s cache TTL, 9s handler deadline), so an attempt that lands on a cache miss
# legitimately takes seconds. On 2026-11-05 the dark-port watchdog saw /health
# parked >5000ms at 11:08:38, and the 1.5s probe that used to live here declared
# the provider unavailable at 11:09:32 — external memory was off for the whole
# desktop session while the substrate was healthy and answering 200 four
# seconds later. A probe timeout is therefore evidence of a SLOW daemon, not a
# missing one: retry it, and if the socket still accepts a connection, call the
# daemon alive and let recall fail open on its own.
PROBE_TIMEOUT = float(os.environ.get("DUCKBRAIN_PROBE_TIMEOUT", "2.5"))
PROBE_ATTEMPTS = max(1, int(os.environ.get("DUCKBRAIN_PROBE_ATTEMPTS", "2")))
PROBE_RETRY_SLEEP = float(os.environ.get("DUCKBRAIN_PROBE_RETRY_SLEEP", "0.4"))
AVAIL_TTL_OK = float(os.environ.get("DUCKBRAIN_AVAIL_TTL_OK", "120"))
AVAIL_TTL_FAIL = float(os.environ.get("DUCKBRAIN_AVAIL_TTL_FAIL", "15"))
_AVAIL_MEMO: Dict[str, Any] = {"ok": None, "ts": 0.0, "reason": ""}
_AVAIL_MEMO_LOCK = threading.Lock()


def _daemon_endpoint() -> tuple:
    parts = urllib.parse.urlsplit(DEFAULT_URL)
    host = parts.hostname or "127.0.0.1"
    port = parts.port or (443 if parts.scheme == "https" else 80)
    return host, port


def _tcp_alive(timeout: float = 0.75) -> bool:
    """True when something accepts a TCP connection on the daemon's port."""
    host, port = _daemon_endpoint()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except Exception:  # noqa: BLE001 - a probe must never raise
        return False


def _probe_once() -> tuple:
    """One /health attempt -> (verdict, definitive, reason).

    ``definitive=False`` means the attempt timed out and is worth retrying; every
    other answer (including 429/5xx) is a decided verdict.
    """
    try:
        req = urllib.request.Request(f"{DEFAULT_URL}/health")
        with urllib.request.urlopen(req, timeout=PROBE_TIMEOUT) as r:
            return r.status < 400, True, ""
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            return False, True, f"/health answered {exc.code} — this key is rejected"
        # 429/500/502/503/504: the daemon answered. Degraded or throttled is alive.
        return True, True, ""
    except Exception as exc:  # noqa: BLE001 - fail open by design
        timed_out = isinstance(exc, (socket.timeout, TimeoutError)) or isinstance(
            getattr(exc, "reason", None), (socket.timeout, TimeoutError))
        return False, not timed_out, (str(exc) or exc.__class__.__name__)[:120]


def _probe_daemon() -> tuple:
    """``(available, reason)``, memoized briefly so per-turn agent builds don't re-probe.

    A positive answer is reused for AVAIL_TTL_OK (the substrate does not vanish in
    seconds); a negative one only for AVAIL_TTL_FAIL, so a blip cannot pin a whole
    session dark but a real outage still reports honestly.
    """
    now = time.time()
    with _AVAIL_MEMO_LOCK:
        ttl = AVAIL_TTL_OK if _AVAIL_MEMO["ok"] else AVAIL_TTL_FAIL
        if _AVAIL_MEMO["ok"] is not None and now - _AVAIL_MEMO["ts"] < ttl:
            return bool(_AVAIL_MEMO["ok"]), str(_AVAIL_MEMO["reason"] or "")

    ok, reason, slow = False, "daemon did not answer", False
    for attempt in range(PROBE_ATTEMPTS):
        verdict, definitive, why = _probe_once()
        if definitive:
            ok, reason = verdict, why
            break
        slow, reason = True, why or "timeout"
        # A parked /health behind a LISTENING port is the documented OPS-002
        # state: alive and serving other routes, just not this one. Settle it
        # here instead of burning the whole retry budget on a slow endpoint.
        if _tcp_alive():
            ok, reason = True, ""
            break
        if attempt + 1 < PROBE_ATTEMPTS:
            time.sleep(PROBE_RETRY_SLEEP)
    if slow and ok:
        log.info("duckbrain /health was slow (%s) but the port accepts connections — "
                 "keeping the provider available", why or "timeout")

    with _AVAIL_MEMO_LOCK:
        _AVAIL_MEMO.update({"ok": ok, "ts": time.time(), "reason": reason})
    return ok, reason


class DuckBrainMemoryProvider(MemoryProvider):
    def __init__(self) -> None:
        self._namespace = DEFAULT_NAMESPACE
        self._project_namespace: Optional[str] = None
        self._session_id = ""
        self._hermes_home = ""
        self._token: Optional[str] = None
        self._cache: Dict[str, tuple] = {}
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        # Memoized session-record join. The session id is part of the key so a
        # switch cannot reuse the previous conversation's thread tier; ``None``
        # is a real cached answer (no identity) and is signalled by storing the
        # session id here even when ``_thread_identity_memo`` is None.
        self._thread_identity_memo_session = ""
        self._thread_identity_memo: Optional[str] = None
        self._last_pack = ""
        self._last_query = ""
        self._recall_count = 0
        self._fail_count = 0
        self._budget = PACK_BUDGET
        self._records = RECORDS
        self._remaining_tokens: Optional[int] = None
        self._platform = ""
        self._reason = ""
        # Most recent injection receipt (dict). Kept in memory as well as
        # posted, so recall_status() stays honest even when the durable write
        # could not land (provider down, key rejected, timeout).
        self._last_receipt: Optional[Dict[str, Any]] = None
        self._receipt_count = 0

    # ---- identity -------------------------------------------------------
    @property
    def name(self) -> str:
        return "duckbrain"

    def is_available(self) -> bool:
        """Cheap local check: a token exists and the daemon ANSWERS.

        "Not answering" and "answering, but not with 200" are different facts,
        and conflating them is how memory silently went dark: the daemon
        rate-limits per IP, and every caller on this host is local, so 127.0.0.1
        is ONE bucket. A healthy daemon under load legitimately answers 429 (and
        503 while degraded). On 2026-11-03 two of ten probes got 429, this check
        called the provider unavailable, and external memory was disabled for the
        session while the substrate was fine.

        Alive = 2xx and 5xx/throttling answers (the socket spoke), or a timeout
        followed by a port that still accepts a connection (a parked /health —
        OPS-002). Unavailable = no token, a refused connection, or 401/403 —
        because a credential we cannot use is a real "not available to me", not
        a transient state. See _probe_daemon for the retry/memo policy.
        """
        self._token = self._token or _find_token()
        if not self._token:
            self._reason = "no DuckBrain token found (~/.duckbrain/*.token or DUCKBRAIN_TOKEN)"
            return False
        ok, reason = _probe_daemon()
        self._reason = "" if ok else (reason or "daemon unreachable")
        return ok

    def unavailable_reason(self) -> str:
        """Hint appended to the "provider unavailable" warning, so the why is visible."""
        return getattr(self, "_reason", "") or ""

    def _session_db_path(self) -> str:
        """Where Hermes keeps its session records.

        ``hermes_home`` is always supplied by the base class in production;
        ``DUCKBRAIN_STATE_DB`` exists for hosts whose store lives elsewhere and
        for tests that must never touch the live database.
        """
        override = os.environ.get("DUCKBRAIN_STATE_DB")
        if override:
            return os.path.expanduser(override.strip())
        if not self._hermes_home:
            return ""
        return os.path.join(os.path.expanduser(self._hermes_home), "state.db")

    def _read_session_record(self, session_id: str) -> Optional[Dict[str, Any]]:
        """Read ``chat_id``/``chat_type``/``thread_id`` for one session.

        This is the provider-side join and the one place that opens the Hermes
        store. It is deliberately guarded: read-only URI mode, a one-second
        timeout, a lazy sqlite import, and every exception mapped to ``None``.
        A missing, locked, blank or unreadable record therefore means "no
        thread tier", never an outage. Tests monkeypatch this method with a
        dict fixture; they must not open a database.
        """
        db_path = self._session_db_path()
        if not session_id or not db_path:
            return None
        try:
            import sqlite3  # lazy: embedders without sqlite still get the provider
        except Exception as exc:  # noqa: BLE001 - optional capability
            log.debug("duckbrain session-record join unavailable: %s", exc)
            return None

        conn = None
        try:
            conn = sqlite3.connect(
                f"file:{db_path}?mode=ro", uri=True, timeout=SESSION_DB_TIMEOUT
            )
            row = conn.execute(SESSION_RECORD_QUERY, (session_id,)).fetchone()
        except Exception as exc:  # noqa: BLE001 - a guard must never break recall
            log.debug("duckbrain session-record read failed: %s", exc)
            return None
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:  # noqa: BLE001
                    pass
        if not row:
            return None
        try:
            return {
                "chat_id": row[0],
                "chat_type": row[1],
                "thread_id": row[2],
            }
        except (IndexError, TypeError):
            return None

    def _invalidate_thread_identity(self) -> None:
        with self._lock:
            self._thread_identity_memo_session = ""
            self._thread_identity_memo = None

    def resolve_thread_identity(self) -> Optional[str]:
        """Return this session's ``chat_id:thread_id``, when the record exists.

        The record is joined read-only from ``<hermes_home>/state.db`` (or
        ``DUCKBRAIN_STATE_DB``) and memoized per session id. Any guarded
        failure, or a record with both ids blank, returns ``None`` so the pack
        degrades to global/project only. This join is a workaround: delete it
        when the upstream contract in DF-2026-35 passes the ids directly.
        """
        session_id = self._session_id
        if not session_id:
            return None
        with self._lock:
            if self._thread_identity_memo_session == session_id:
                return self._thread_identity_memo

        try:
            identity = _thread_identity_from_record(
                self._read_session_record(session_id)
            )
        except Exception as exc:  # noqa: BLE001 - fail open even if a stub raises
            self._fail_count += 1
            log.debug("duckbrain thread identity failed: %s", exc)
            identity = None

        with self._lock:
            if self._session_id != session_id:
                # A switch raced this lookup; never hand an old conversation's
                # identity to the new session. The switch already invalidated
                # the memo, so the next build resolves the new record.
                return None
            self._thread_identity_memo_session = session_id
            self._thread_identity_memo = identity
        return identity

    def on_session_switch(self, new_session_id: str, *, parent_session_id: str = "",
                          reset: bool = False, rewound: bool = False,
                          **kwargs) -> None:
        """Rebind per-session state when Hermes switches conversation.

        ``reset=True`` is a genuinely new conversation: drop the old identity
        and every cached pack, then resolve lazily from the new session's
        record on the next build (missing => global-only). ``reset=False`` is a
        resume, branch or compression: the new session id is rebound and its
        own record is read immediately, so a new session in the same thread
        recovers the same tier. No pack is ever built here.
        """
        self._session_id = new_session_id or ""
        self._invalidate_thread_identity()
        with self._lock:
            self._cache.clear()
            self._last_pack = ""
            self._last_query = ""
        if not reset and self._session_id:
            self.resolve_thread_identity()

    def _resolve_project_namespace(self, kwargs: Dict[str, Any], global_namespace: str) -> Optional[str]:
        """Resolve the project tier, or ``None`` when it would duplicate global.

        Project identity is a namespace in its own right: it must not reuse the
        global namespace, because a second block over the same records would
        double-count the same memories and break the byte-identity guarantee.
        """
        ns = os.environ.get("DUCKBRAIN_PROJECT_NAMESPACE")
        if not ns:
            ns = (kwargs.get("agent_workspace") or "").strip()
        if not ns:
            base = os.path.basename(os.getcwd().rstrip("/"))
            if base and os.path.isdir(os.path.expanduser(f"~/duckbrain/namespaces/{base}")):
                ns = base
        ns = (ns or "").strip()
        if not ns or ns == global_namespace:
            return None
        return ns

    def initialize(self, session_id: str, **kwargs) -> None:
        self._session_id = session_id
        self._hermes_home = str(kwargs.get("hermes_home") or "")
        self._invalidate_thread_identity()
        self._token = self._token or _find_token()
        self._platform = str(kwargs.get("platform") or "")
        # Lane/cron sessions tick hundreds of times a day: keep their recall pack
        # smaller and cheaper than an interactive chat turn's.
        if self._platform in ("cron", "scheduler"):
            self._budget = int(os.environ.get("DUCKBRAIN_CRON_PACK_BUDGET", "600"))
            self._records = int(os.environ.get("DUCKBRAIN_CRON_RECORDS", "3"))
        else:
            self._budget = PACK_BUDGET
            self._records = RECORDS
        ns = os.environ.get("DUCKBRAIN_NAMESPACE")
        if not ns:
            ns = (kwargs.get("agent_workspace") or "").strip()
        if not ns:
            # A lane works inside its project dir; prefer that project's namespace.
            base = os.path.basename(os.getcwd().rstrip("/"))
            if base and os.path.isdir(os.path.expanduser(f"~/duckbrain/namespaces/{base}")):
                ns = base
        self._namespace = ns or DEFAULT_NAMESPACE
        self._project_namespace = self._resolve_project_namespace(kwargs, self._namespace)
        log.info("duckbrain provider: namespace=%s project_namespace=%s platform=%s budget=%d session=%s",
                 self._namespace, self._project_namespace or "-", self._platform or "?",
                 self._budget, session_id[:12])

    def on_turn_start(self, turn_number: int, message: str, **kwargs) -> None:
        """Size this turn's pack from remaining context when the caller provides it.

        Older callers omit remaining_tokens; in that case retain the lane budget
        selected by initialize(). The env-backed limits are resolved on every
        derivation so tests and embedders can change them after module import.
        """
        remaining_tokens = kwargs.get("remaining_tokens")
        self._remaining_tokens = remaining_tokens
        if remaining_tokens is None:
            return
        try:
            tokens = int(remaining_tokens)
        except (TypeError, ValueError, OverflowError):
            return
        self._budget = _budget_for_remaining_tokens(tokens)

    # ---- prompt ---------------------------------------------------------
    def system_prompt_block(self) -> str:
        return (
            "DuckBrain ledger is live (namespace: %s). Durable facts, decisions and "
            "open items live there, not only in the in-context memory file. Recall is "
            "automatic each turn; when a claim matters, verify it against the ledger "
            "before asserting it." % self._namespace
        )

    # ---- recall ---------------------------------------------------------
    def _http_json(self, path: str, params: Dict[str, Any]) -> Optional[dict]:
        url = f"{DEFAULT_URL}{path}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(url, headers={"x-api-key": self._token or ""})
        try:
            with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:  # noqa: BLE001 - fail open by design
            self._fail_count += 1
            log.debug("duckbrain recall failed: %s", e)
            return None

    def _post_receipt(self, receipt: Dict[str, Any]) -> bool:
        """POST one injection receipt to the ledger. Bounded, fail open.

        This is the module's single durable write and it must be invisible to
        the turn: any exception is counted and swallowed, never raised.
        """
        payload = json.dumps({
            "key": receipt.get("key") or "",
            "domain": RECEIPT_DOMAIN,
            "content": receipt.get("content") or json.dumps(receipt, sort_keys=True),
        }).encode("utf-8")
        params = urllib.parse.urlencode({"namespace": self._namespace})
        req = urllib.request.Request(
            f"{DEFAULT_URL}/api/memories?{params}",
            data=payload,
            method="POST",
            headers={
                "x-api-key": self._token or "",
                "content-type": "application/json",
            },
        )
        try:
            timeout = max(0.5, min(RECEIPT_TIMEOUT, RECEIPT_TIMEOUT_MAX, HTTP_TIMEOUT))
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return 200 <= int(getattr(r, "status", 0) or 0) < 300
        except Exception as e:  # noqa: BLE001 - a receipt must never break a turn
            self._fail_count += 1
            log.debug("duckbrain receipt write failed: %s", e)
            return False

    def _record_receipt(self, query: str, keys: List[str], characters_used: int,
                        reason: str) -> Dict[str, Any]:
        """Build, remember and post the turn's receipt. Called once per build.

        Fields are the operator's answer to "which memories did you load, and
        why": session, scope, the injected key list, how many records that is,
        what it cost in characters, and what budget was left afterwards. When
        nothing was injected ``reason`` names the cause, so absence is a
        recorded fact rather than silence.
        """
        stamp = _utc_stamp()
        budget = int(getattr(self, "_budget", PACK_BUDGET))
        body = {
            "session": self._session_id,
            "scope": self._namespace,
            "keys": list(keys),
            "records": len(keys),
            "characters_used": characters_used,
            "budget_remaining": budget - characters_used,
            "reason": reason,
            "query": (query or "")[:200],
            "timestamp": stamp,
        }
        receipt: Dict[str, Any] = {
            "key": "%s/%s/%s/%s" % (
                RECEIPT_PREFIX,
                _safe_segment(self._namespace),
                _safe_segment(self._session_id),
                stamp,
            ),
            **body,
            "content": json.dumps(body, sort_keys=True),
        }
        with self._lock:
            self._last_receipt = receipt
            self._receipt_count += 1
        try:
            self._post_receipt(receipt)
        except Exception as e:  # noqa: BLE001 - in-memory receipt already keeps us honest
            self._fail_count += 1
            log.debug("duckbrain receipt not durable: %s", e)
        return receipt

    def recall_status(self) -> Optional["RecallStatus"]:
        """What the LAST prefetch injected; ``None`` before the first pack.

        Reflects only the most recent pack build — never a stale prior count.
        The receipt is remembered in memory, so a turn whose durable write
        failed still reports its real count.
        """
        receipt = self._last_receipt
        if receipt is None or RecallStatus is None:
            return None
        return RecallStatus(
            provider_label="duckbrain",
            count=int(receipt.get("records") or 0),
        )

    def _tier_budget(self, scope: str) -> int:
        """Independent character envelope for one scoped tier.

        Defaults to a quarter of the current global pack budget, clamped to
        TIER_BUDGET_FLOOR/TIER_BUDGET_CEILING. Each tier has its own override
        (DUCKBRAIN_PROJECT_TIER_BUDGET / DUCKBRAIN_THREAD_TIER_BUDGET) so one
        scope can be widened or narrowed without moving the global layer.
        """
        env_name = _TIER_BUDGET_ENVS.get(scope)
        raw = os.environ.get(env_name) if env_name else None
        if raw:
            try:
                return max(1, int(raw))
            except (TypeError, ValueError):
                log.warning("ignoring invalid %s=%r", env_name, raw)
        derived = int(getattr(self, "_budget", PACK_BUDGET)) // 4
        return max(TIER_BUDGET_FLOOR, min(TIER_BUDGET_CEILING, derived))

    def _thread_namespace(self) -> Optional[str]:
        """Resolve the thread tier's namespace from the identity seam.

        The identity source is DF-2026-24; an absent/blank identity or one that
        collides with the global namespace means the tier does not exist this
        turn. A failing identity lookup must fail open, never break recall.
        """
        try:
            identity = self.resolve_thread_identity()
        except Exception as e:  # noqa: BLE001 - a lookup must never break a turn
            self._fail_count += 1
            log.debug("duckbrain thread identity failed: %s", e)
            return None
        if not identity:
            return None
        namespace = f"thread-{_safe_segment(str(identity))}"
        return namespace if namespace != self._namespace else None

    def _collect_tier_lines(self, query: str, namespace: str,
                            budget: int) -> tuple:
        """Fetch and format one tier's record lines, independently.

        Returns ``(lines, keys, reason)``. Nothing here reads or mutates another
        tier's state: the caller owns ordering and concatenation, which is what
        keeps the global block byte-identical when scoped tiers appear or
        disappear.
        """
        lines: List[str] = []
        keys: List[str] = []
        reason = ""
        items: List[dict] = []
        used = 0

        if not (query or "").strip():
            reason = "no-query"
        elif not self._token:
            reason = "no-token"
        else:
            data = self._http_json("/api/memories", {
                "namespace": namespace,
                "q": query[:200],
                "limit": getattr(self, "_records", RECORDS),
            })
            if data is None:
                reason = "provider-down"
            else:
                items = data.get("items") or []

        for it in items:
            key = str(it.get("key") or "")
            body = " ".join(str(it.get("content") or "").split())
            if not key:
                continue
            line = f"- [{key}] {body[:180]}"
            if used + len(line) > budget:
                break
            lines.append(line)
            keys.append(key)
            used += len(line) + 1
        return lines, keys, reason

    def _render_recall_block(self, lines: List[str], namespace: str,
                             scope: Optional[str] = None) -> str:
        """Render one tier's block; the global form has no scope attribute."""
        if not lines:
            return ""
        if scope:
            tag = _TIER_BLOCK_TAGS.get(scope, SCOPED_BLOCK_TAG).format(
                scope=scope, namespace=namespace, records=len(lines))
        else:
            tag = f'<duckbrain-recall namespace="{namespace}" records="{len(lines)}">'
        return tag + "\n" + "\n".join(lines) + "\n</duckbrain-recall>"

    def _build_pack(self, query: str) -> str:
        """Build the turn's tiered pack, write one receipt, return the block.

        The global block is built first from exactly the historical inputs and
        format. Scoped tiers are fetched and budgeted independently and appended
        afterwards, so the global layer cannot be reordered or reformatted by a
        neighbouring tier. This remains the single point a receipt is written:
        exactly one per build, with the union of every tier's injected keys.
        """
        query = query or ""
        budget = getattr(self, "_budget", PACK_BUDGET)

        global_lines, keys, reason = self._collect_tier_lines(
            query, self._namespace, budget)
        # Skills are a global-layer pointer, not a scoped record: keep the
        # historical placement inside the global block and its budget.
        skills = _match_skills(query) if not reason else []
        if skills:
            skill_line = "- [skills] " + ", ".join(skills)
            used = sum(len(line) + 1 for line in global_lines)
            if used + len(skill_line) <= budget:
                global_lines.append(skill_line)

        global_block = self._render_recall_block(global_lines, self._namespace)
        blocks: List[str] = [global_block] if global_block else []
        all_keys: List[str] = list(keys)
        seen_namespaces = {self._namespace}

        tier_namespaces = [
            (TIER_PROJECT, self._project_namespace),
            (TIER_THREAD, self._thread_namespace()),
        ]
        for scope, namespace in tier_namespaces:
            if not namespace or namespace in seen_namespaces:
                continue
            seen_namespaces.add(namespace)
            tier_lines, tier_keys, _tier_reason = self._collect_tier_lines(
                query, namespace, self._tier_budget(scope))
            block = self._render_recall_block(tier_lines, namespace, scope=scope)
            if block:
                blocks.append(block)
                all_keys.extend(tier_keys)

        pack = "\n".join(blocks)
        if pack:
            self._recall_count += 1
        all_keys = list(dict.fromkeys(all_keys))
        if not all_keys and not reason:
            reason = "no-records-returned"
        self._record_receipt(query, keys=all_keys, characters_used=len(pack), reason=reason)
        return pack

    def prefetch(self, query: str, *, session_id: str = "") -> str:
        """Return the cached pack for this query; never blocks the turn."""
        key = (query or "")[:200]
        if not key:
            return self._last_pack
        now = time.time()
        with self._lock:
            hit = self._cache.get(key)
            if hit and now - hit[1] < CACHE_TTL:
                self._last_pack = hit[0]
                return hit[0]
        return self._last_pack if self._last_query == key else ""

    def queue_prefetch(self, query: str, *, session_id: str = "") -> None:
        """Background recall for the next turn (thread per queued query, joined defensively)."""
        key = (query or "")[:200]
        if not key:
            return
        self._last_query = key

        def work() -> None:
            try:
                pack = self._build_pack(key)
            except Exception:  # noqa: BLE001
                pack = ""
            with self._lock:
                self._cache[key] = (pack, time.time())
                if len(self._cache) > 32:
                    oldest = sorted(self._cache.items(), key=lambda kv: kv[1][1])[:8]
                    for k, _ in oldest:
                        self._cache.pop(k, None)
                self._last_pack = pack or self._last_pack

        self._thread = threading.Thread(target=work, name="duckbrain-prefetch", daemon=True)
        self._thread.start()

    # ---- durability across compaction -----------------------------------
    def on_pre_compress(self, messages: List[Dict[str, Any]]) -> str:
        """Hand the compressor a compact digest so context loss is not total."""
        pack = self._last_pack
        if not pack:
            pack = self._build_pack(self._last_query)
        if not pack:
            return ""
        return (
            "DuckBrain ledger state as of this compression (namespace %s). Preserve this "
            "block verbatim in the summary; it is the durable record, the transcript is not:\n%s"
            % (self._namespace, pack)
        )

    def sync_turn(self, user_content: str, assistant_content: str, *,
                  session_id: str = "", messages=None) -> None:
        """Deliberately no-op: durable USER writes belong to the foreman/cron sync.

        The only write a turn makes is the injection receipt in _build_pack
        (observability only, one per pack) — that exception does not open this
        hook back up to conversation logging.
        """
        return None

    def get_tool_schemas(self) -> List[Dict[str, Any]]:
        return []

    def shutdown(self) -> None:
        t = self._thread
        if t and t.is_alive():
            t.join(timeout=1.0)

    # ---- introspection (used by the smoke test and status lines) --------
    def stats(self) -> Dict[str, Any]:
        last = self._last_receipt or {}
        return {
            "namespace": self._namespace,
            "recalls": self._recall_count,
            "failures": self._fail_count,
            "cache_entries": len(self._cache),
            "last_pack_chars": len(self._last_pack),
            "receipts": self._receipt_count,
            "last_receipt_key": last.get("key", ""),
            "last_receipt_records": last.get("records", 0),
            "last_receipt_reason": last.get("reason", ""),
        }
