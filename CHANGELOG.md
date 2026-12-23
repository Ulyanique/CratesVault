# Changelog

## Unreleased

- Stage a proposed Windows 2022 workflow at `workflows-updates/windows-build.yml` for manual installation; it runs regression tests, builds the x64 NSIS installer, and uploads it as a short-lived artifact when activated.

- Generate a static sparse-registry index/config for checksum-verified crate archives so public GitHub repositories can serve selected versions to Cargo projects.
- Add Settings fields for the public registry owner/repository and branch, plus Storage actions to build and verify the published index/archive URLs. Rebuilds replace per-crate version records from verified archives and prune stale entries, preserving prior entries for crates whose rebuild failed; verification checks public index records against local checksums and confirms configured archive URLs respond; an opt-in, cancellable byte mode streams published archives and hashes them against the sparse index.

- Add automated regression coverage for sparse-index pruning/checksum failures, vendor ZIP integrity and source exclusions, Cargo.lock path-dependency detection, and published-registry verification.

- Keep the first screen focused on Cargo.lock → crate list → download or vendor ZIP. Add drag-and-drop with manual file-picker fallback, make Russian the default with an RU/EN switch, and add clearer verified/remaining counts, per-package search, status filters, sorting, and cancellable downloads. Keep optional tools in Advanced mode.

- Make Downloads show the active queue progress and the latest per-crate results; make Storage report the selected archive directory, count, and bytes used.
- Add selection-panel collapse and filtering, and require confirmation before clearing the entire selection.
- Keep Projects and Cargo.lock as the primary workflow; persist the lockfile's display name across reloads.

- Add a persisted Windows desktop storage-folder setting; downloads and vendor exports now use the selected archive location.

- Make Projects/Cargo.lock import the default workflow and display exact locked package versions with real download states; detect referenced local/path packages and warn that they are not included in vendor ZIPs.
- Stream download archives to temporary files while reporting per-crate stages and received bytes over a narrow Electron progress event.

- Added a Cargo-compatible server vendor ZIP export from a Cargo.lock: registry source trees, per-file checksum manifests, Cargo.lock, offline source replacement config, and usage instructions. Choosing the ZIP action now fetches and verifies any missing locked crates before building the package.

- Persist selected crate versions across page reloads using browser local storage.
- Added an Electron desktop shell with isolated preload IPC, verified `.crate` download path, and Windows PowerShell start/build scripts.

- Added browser development shell with compact dark navigation and dependency selection panel.
- Added live crates.io search with an identifying User-Agent and explicit network/error states.
- Added initial CrateVault Bundle v1 import/export and locally saved selections.
- Documented phase boundaries and browser-only limitations; no simulated downloads or offline claims.
