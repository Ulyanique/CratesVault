# CrateVault

CrateVault is a local-first Rust dependency manager designed around **Select → Resolve → Download → Export**. This repository currently contains the first browser-development slice: a React/TypeScript/Vite UI with live crates.io search and portable CrateVault Bundle v1 import/export.

## Run the browser preview

Requirements: Node.js 20+ and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. Search requests go directly to the public crates.io API. Selected crates and saved collections persist in this browser's local storage. Browser mode cannot access local folders or download/store `.crate` archives.

## Windows desktop app (early prototype)

Requirements: Windows 10/11 x64 and Node.js 22.12+ with npm.

- Double-click `start.ps1` (or run `powershell -ExecutionPolicy Bypass -File .\\start.ps1`) to install npm dependencies when needed and start the Electron development app.
- Run `build.ps1` to install dependencies and create the Windows x64 NSIS installer under `release\\`.
- Search/select crates, or use **Import Cargo.lock** to load exact crates.io package versions and lockfile SHA-256 checksums. Non-crates.io registry, Git and local path packages are skipped and reported.
- Choose **Download offline packages**. Electron fetches each exact archive, checks the official registry SHA-256 against registry metadata and (when imported) Cargo.lock, then stores it under `%APPDATA%\\cratevault\\storage\\crates\\<name>\\<version>.crate`. Failed integrity checks are discarded, not marked complete.

This desktop download path is an early Electron implementation, not the planned Rust/SQLite download engine. Cargo.lock import downloads the locked crates.io `.crate` archives; it does not build a Cargo vendor directory or establish offline build readiness. Git/local path dependencies and alternative registries are not acquired. Cargo still needs the project source, all relevant dependency sources and appropriate registry configuration for a fully offline build. Project-folder Cargo analysis and `cargo vendor` integration remain unimplemented.

## Current functionality

- Search crates.io by crate name or description; results are sorted by downloads.
- Add/remove crates from a selection (search currently selects the latest listed version).
- Import and validate a basic schema-version-1 `.cvault.json` bundle.
- Export a portable `.cvault.json` file and save named selections in browser local storage.
- Clear distinction between browser-only features and desktop-backend features.

## Build

```sh
npm run build
```

See [ROADMAP.md](ROADMAP.md) for delivery status and [ARCHITECTURE.md](ARCHITECTURE.md) for the intended application boundaries.
