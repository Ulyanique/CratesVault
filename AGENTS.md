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

A narrow vendor-export smoke test was run in this environment: the Electron IPC export handler was invoked with a valid Cargo.lock and the saved `adler2 2.0.1` archive, the resulting ZIP was extracted into a matching fixture, and `cargo check --locked --offline` passed. This exercises vendor ZIP creation and Cargo's directory-source replacement for one dependency; it does not cover multi-crate dependency graphs, the Windows UI/runtime, registry publication, or a fully isolated server.
