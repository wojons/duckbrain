# DuckBrain Documentation

Welcome to the DuckBrain documentation! DuckBrain is an AI Memory System with Git-versioned persistence.

## What is DuckBrain?

DuckBrain provides AI agents with **persistent, queryable, version-controlled memory** — without running a traditional database. Memories are stored as append-only JSONL files, queried via DuckDB (including vector search), and fully versioned by Git.

**Core Value:** Agents can remember and learn across sessions with full history, zero-cost branching, and collaborative sharing — all without database operations.

DuckBrain is a git-native, agent-first memory system built on DuckDB, with MCP and HTTP access and namespace-local history; the “Supabase-for-DuckDB” phrase is a roadmap analogy for additive generic REST, declared-schema, and realtime work — and the declared-schema table REST and role/auth layers are merged and verified on `main` (2026-12-03) but are not part of a tagged release yet — not a claim of Supabase compatibility or managed-service parity. See [Positioning & Roadmap](guide/positioning) for the full capability matrix (available now / verified on `main` / implemented on branch / planned / non-goal), the as-of recall walkthrough, and source notes.

## Quick Links

- [Positioning & Roadmap](guide/positioning) - What exists now, what is planned, and what DuckBrain is not
- [Getting Started](guide/getting-started) - Installation and first steps
- [CLI Reference](guide/cli-reference) - Every CLI verb, flag, and safety semantic
- [AI Agent Configuration](guide/ai-configure) - Configure DuckBrain for Claude, Cursor, and other AI agents
- [MCP Tools Reference](api/mcp-tools) - Complete MCP tool documentation
- [HTTP API](api/http-api) - REST API endpoints
- [Configuration](guide/configuration) - Environment variables and settings
- [Deployment](guide/deployment) - Docker, production setup
- [Muster Connection Surfaces](muster-integration) - Optional: generated CLI, MCP server, and Unix-socket proxy daemon over the same HTTP API (additive; existing paths stay default)

## Features

- 🧠 **Hierarchical Memory Keys** — Filesystem-style paths (`/projects/mcp/schema`)
- 🔍 **Vector Search** — Built-in similarity search with DuckDB VSS
- 🌳 **Git Version Control** — Full audit trail, branching, time-travel
- 🚀 **Multiple Interfaces** — MCP server, HTTP API, CLI, Web UI
- 👥 **Multi-Agent Ready** — HTTP mode with worktrees for concurrent access
- 🎨 **Beautiful Web UI** — Glassmorphism theme, real-time updates
- 📱 **Keyboard Shortcuts** — Power-user friendly navigation

## Architecture

DuckBrain uses a layered architecture:

- **MCP Layer** - Model Context Protocol server for AI agent integration
- **HTTP Layer** - REST API for web UI and remote access
- **CLI Layer** - Command-line interface for scripting and automation
- **Storage Layer** - JSONL files with DuckDB query layer
- **Git Layer** - Automatic versioning and branching

## Getting Help

- 💬 [GitHub Discussions](https://github.com/wojons/duckbrain/discussions)
- 🐛 [Report Issues](https://github.com/wojons/duckbrain/issues)
- 📧 Contact: [Your email/contact]

## License

- **Code**: Apache License 2.0
- **Brand Assets**: CC BY-NC-ND 4.0
- See [License Information](guide/license) for details
