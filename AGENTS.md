# Agent environment notes

## Project checks

Run `npm test` for the Node.js regression suite and `npm run build` for the production UI build. The proposed Windows CI workflow is staged at `workflows-updates/windows-build.yml`; it is not active until manually moved into `.github/workflows/`. The tests mock Electron IPC and the upstream crates.io index; they cover index pruning, preservation of prior records on checksum failure, vendor ZIP export/checksum rejection, explicit exclusion of Git/alternate-registry lockfile sources, detection of referenced local path packages without miscounting the workspace root, exact allowlisting of crates.io source URLs so lookalike registry hosts are not accepted, and published-registry verification for config, index checksums, download reachability, untrusted URL rejection, streamed remote archive checksum validation, and cancellation of a running verification. The verification tests mock public GitHub Raw responses; they do not make a live request to the configured repository.

## Rust/Cargo toolchain

This workspace can use the PyPI-bundled Linux toolchain `arena-rust-toolchain==1.97.0` when `cargo`/`rustc` are not already available. The package includes Rust, Cargo, Clippy, rustfmt, and `wasm32-unknown-unknown`; it does not include rustdoc.

The published 1.97.0 package metadata/docs are inconsistent: `[all]` installs only data packages 1–3, its installer also requires nonexistent `arena-rust-toolchain-data4`, and it expects a system `zstd` executable. For this environment the wheel source was inspected, the three published data wheels were installed in an isolated venv, the installer was patched locally to list only those three existing packages, and a small `zstd` CLI shim backed by Python `zstandard` was used to extract the bundled archive. No workaround changes were made to this repository's runtime/application code.

The extracted toolchain is temporary (not committed): `/tmp/cratevault-rust-toolchain/prefix`. To use it in this workspace session:

```sh
export PATH="/tmp/cratevault-rust-toolchain/prefix/bin:$PATH"
cargo --version
rustc --version
```

Do not claim a Cargo workflow is validated unless the corresponding command was actually run. In particular, compiling an extracted crate via a local path does not validate CrateVault's vendor ZIP or a published sparse registry.

Vendor-export smoke tests were run in this environment through the Electron IPC export handler. First, a valid Cargo.lock and saved `adler2 2.0.1` archive produced a ZIP that passed `cargo check --locked --offline`. A second test used a registry-style lockfile for `crc32fast 1.5.0` plus its transitive dependency `cfg-if 1.0.4`; CrateVault exported both archives and the extracted ZIP passed the same offline check. These cover a small dependency graph and Cargo's directory-source replacement, but not large projects, every optional/build-script path, Windows UI/runtime, registry publication, or a fully isolated server.

The sparse-index rebuild handler was exercised with a mocked crates.io sparse response and the stored `adler2 2.0.1` archive. Its generated `index/config.json` and checksum-matching sparse record were then served over a local HTTP sparse registry. Cargo fetched the crate using the registry source replacement and passed `cargo check --locked`; after warming Cargo's registry/package cache, `cargo check --locked --offline` passed too. This validates the generated sparse-index format and source-replacement flow against a local test server only. The upstream record was mocked, and GitHub Raw/public hosting, actual crates.io requests, and cold fully-offline sparse resolution remain unverified.
