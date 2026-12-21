# Changelog

## Unreleased

- Add a persisted Windows desktop storage-folder setting; downloads and vendor exports now use the selected archive location.

- Make Projects/Cargo.lock import the default workflow and display exact locked package versions with real download states.
- Stream download archives to temporary files while reporting per-crate stages and received bytes over a narrow Electron progress event.

- Added a Cargo-compatible server vendor ZIP export from a Cargo.lock: registry source trees, per-file checksum manifests, Cargo.lock, offline source replacement config, and usage instructions.

- Persist selected crate versions across page reloads using browser local storage.
- Added an Electron desktop shell with isolated preload IPC, verified `.crate` download path, and Windows PowerShell start/build scripts.

- Added browser development shell with compact dark navigation and dependency selection panel.
- Added live crates.io search with an identifying User-Agent and explicit network/error states.
- Added initial CrateVault Bundle v1 import/export and locally saved selections.
- Documented phase boundaries and browser-only limitations; no simulated downloads or offline claims.
