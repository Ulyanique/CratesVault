# CrateVault

CrateVault is a local-first Rust dependency manager designed around **Select → Resolve → Download → Export**. This repository currently contains the first browser-development slice: a React/TypeScript/Vite UI with live crates.io search and portable CrateVault Bundle v1 import/export.

## Run the browser preview

Requirements: Node.js 20+ and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. The default Russian Simple mode starts with a Cargo.lock drop zone; dropping the file loads its exact crates, while manual file selection is available below as a fallback. After import, choose **Download crates** or **Get vendor ZIP**. Use the RU/EN toggle to switch languages. **Advanced mode** reveals Browse, Collections, Downloads, Storage, Settings, and the selection panel. Search requests go directly to the public crates.io API. Selected crates and saved collections persist in this browser's local storage. Browser mode can parse Cargo.lock but cannot access local folders or download/store `.crate` archives.

## Windows desktop app (early prototype)

Requirements: Windows 10/11 x64 and Node.js 22.12+ with npm.

- Double-click `start.ps1` (or run `powershell -ExecutionPolicy Bypass -File .\\start.ps1`) to install npm dependencies when needed and start the Electron development app.
- Run `build.ps1` to install dependencies and create the Windows x64 NSIS installer under `release\\`.
- Search/select crates, or use **Import Cargo.lock** to load exact crates.io package versions and lockfile SHA-256 checksums. Git, local/path, and non-crates.io registry packages are skipped and reported.
- In **Settings → Storage folder**, choose a local or mounted destination. In development (`start.ps1`), the default storage root is this repository checkout, so archives go to `crates\\<name>\\<version>.crate`. In the packaged installer the default is `%APPDATA%\\cratevault\\storage` because the install directory is often read-only; point Settings to a writable clone of your public crate repository to publish there. You can also set `CRATEVAULT_REPO_ROOT` to an absolute path before launch. Changing the root affects future downloads and does not move existing archives.
- CrateVault writes verified archives but does not run `git add`, commit, or push. To expose the files publicly, review them and publish the `crates/` directory yourself. Consider repository size limits or Git LFS for a large archive collection.
- To publish a Cargo-compatible GitHub source, set **Settings → Public Cargo registry** to the public `owner/repository` and branch. Download crates (or reuse the tracked archives), then choose **Storage → Build registry index**. CrateVault fetches the official sparse-index records, verifies each archive checksum, and writes `index/config.json` plus index records for the archive versions present. Review and commit both `crates/` and `index/`; CrateVault never commits or pushes. After publishing, choose **Verify published** in Settings to check that the public index, each local archive's checksum record, and configured download URLs are reachable. **Verify bytes** additionally streams every published archive and compares its SHA-256 with the index; this uses bandwidth proportional to the full registry size and can be cancelled while it runs.
- In a consumer project, add the source replacement shown in Settings to `.cargo/config.toml`:

  ```toml
  [source.crates-io]
  replace-with = "cratevault"

  [source.cratevault]
  registry = "sparse+https://raw.githubusercontent.com/Ulyanique/CratesVault/main/index/"
  ```

  Use your own repo and branch in that URL. Cargo can fetch indexed archives from public GitHub raw URLs without contacting crates.io, but it still needs network access to GitHub. Only versions represented by committed index records and matching `.crate` files are available. For servers with no network access at all, use the vendor ZIP flow instead.
- Choose **Download crates**. The app shows the current crate, stage, completed/total count, and archive bytes as they arrive. Electron streams each archive to a temporary file, checks the official SHA-256 against registry metadata and Cargo.lock, then atomically stores it. Failed integrity checks are discarded, not marked complete.

Choose **Get vendor ZIP** to fetch and verify any missing locked crates, then assemble a Cargo-compatible vendor directory with per-file `.cargo-checksum.json` manifests, the imported `Cargo.lock`, and `.cargo/config.toml` configured to replace crates.io with the local vendor source and use offline mode. On the server, extract/merge that ZIP into the matching project's root, keep its `Cargo.toml` and source files, then run `cargo build --locked --offline` (or your desired Cargo command). Merge the generated `.cargo/config.toml` with any existing Cargo configuration instead of blindly replacing important project settings.

This is an early Electron implementation, not the planned Rust/SQLite engine. The generated package includes crates.io registry archives represented in Cargo.lock. Git dependencies and alternate registries are rejected as incomplete; local path/workspace packages are skipped with a visible warning, and project source is not packaged. A small end-to-end smoke project with a two-crate dependency graph passed `cargo check --locked --offline` using a generated vendor ZIP. This does not validate arbitrary application lockfiles, the Windows app, native system prerequisites, or the public GitHub registry. Use a compatible Rust toolchain and target on the server. Package download does not run crate build scripts; Cargo may run them when the server builds.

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
