# Agent environment notes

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

The sparse-index rebuild handler was also exercised with a mocked crates.io sparse response and the stored `adler2 2.0.1` archive: it generated the expected `index/config.json` and a checksum-matching sparse record. A follow-up Cargo request against a locally served test index timed out before the local server received a request, so Cargo consumption of the generated sparse index is still unverified in this sandbox. Do not treat the mocked-upstream test as validation against crates.io or GitHub Pages/Raw hosting.
