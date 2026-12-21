# Roadmap

Work is incremental; a phase is not considered complete until its acceptance criteria and tests pass.

- [x] **Browser foundation slice** — Vite + React + TypeScript, dark utility UI, crates.io search, basic CrateVault Bundle v1 import/export and locally persisted selection/collections.
- [x] **Electron Windows shell (early)** — Electron main/preload with context isolation, PowerShell start/build scripts, Cargo.lock crates.io package import, checksum-verified archives, a GitHub-hostable sparse-index subset, and a generated Cargo vendor ZIP with checksum manifests/offline config. Build/package still needs execution on Windows; vendor output has not been validated with Cargo in this toolchain-less environment, and this is not the full Phase 1 Rust desktop foundation.
- [ ] **Phase 1 — Foundation** — Rust backend, SQLite, configurable filesystem storage, browser API boundary, Electron desktop shell and Windows startup/package path. Acceptance: browser and desktop launch; backend and frontend independently testable.
- [ ] **Phase 2 — Browse** — crate details, version list/selection, feature controls, caching, pagination and rate-aware API client.
- [ ] **Phase 3 — Download engine** — durable queue, concurrency, retries/cancel/recovery, checksum verification and inventory.
- [ ] **Phase 4 — JSON bundles** — complete schema validation, CRUD, resolved manifests and round-trip compatibility tests.
- [ ] **Phase 5 — Project analysis** — Cargo metadata integration, workspace/lockfile handling, dependency source classification and missing-package analysis.
- [ ] **Phase 6 — Offline export** — Cargo vendor integration, safe project copy, source configuration and actual `cargo check --locked --offline` verification.
- [ ] **Phase 7 — Polish** — Windows packaging, accessibility, error recovery, performance and end-to-end coverage.

## Current slice limitations

The current browser UI does not run Cargo, access arbitrary folders, resolve dependencies, persist data in SQLite, download archives, or provide offline readiness. Do not interpret browser selection as download completion. Rust is not installed in the current build environment, so Rust backend work cannot be verified here until an appropriate toolchain is available.
