# Architecture

## Intended product boundaries

- **React + TypeScript renderer:** navigation, search/selection presentation, bundle editing and status display. In Electron it must not receive unrestricted filesystem access.
- **Rust local service/library:** registry HTTP client, Cargo subprocess integration, filesystem path validation, SHA-256 verification, download queue, SQLite and export operations. Bind to loopback by default; expose only a narrow API.
- **Electron main process:** launch/stop the local Rust executable and expose explicit, validated IPC operations such as choosing a project folder. Do not pass arbitrary filesystem capabilities to renderer code.
- **Filesystem:** package archives and exports; **SQLite:** metadata and durable queue state. Bundle JSON remains portable and independent of the database.

## Current implementation

The current slice is a browser-only Vite app. `src/App.tsx` calls crates.io directly for search and keeps saved collections in `localStorage`. A bundle import is checked for `format`, schema version, and crate name/version fields; export emits the v1 top-level shape. This is intentionally not a complete JSON Schema or a Cargo resolver. Search results select the latest version listed by crates.io, not a user-chosen version. Search is network-dependent. Electron development stores archives by default in the repository checkout under `crates/`; packaged builds use a writable user-data root because the installation directory can be read-only. Settings can point at a separate repository clone. The Electron layer can read Cargo.lock, acquire checksum-verified crates.io archives, and assemble a ZIP containing extracted vendor sources, Cargo checksum manifests and offline Cargo source configuration. It can also generate a static sparse-index subset plus `index/config.json` that points Cargo downloads to the public GitHub raw URLs for archives present locally. The user must publish both `crates/` and `index/`; no commits or pushes happen automatically. Cargo access through this source requires GitHub network access. The vendor ZIP is the separate no-network route. Neither route verifies the final Cargo build in this environment; Git/alternate-registry sources and local project source are outside the ZIP.

## Security/reliability constraints for subsequent phases

- Never execute crate build scripts or procedural macros during acquisition.
- Verify the registry SHA-256 before marking an archive complete; write via temporary file and atomic rename.
- Treat Cargo metadata/resolution as authoritative, and use explicit Cargo subprocess calls instead of recreating resolver semantics.
- Keep project exports separate from their source; never modify original project files.
- Validate crate names and all generated paths; prevent traversal and accidental overwrite.
- Do not expose the local service to external interfaces without explicit opt-in and authentication.
- Report offline readiness only after a real offline Cargo check succeeds.
