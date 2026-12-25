#!/usr/bin/env bash
# Bootstrap the tested Arena Linux toolchain, vendor from this checkout, and build offline.
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_DIR="${CRATEVAULT_ARENA_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/cratevault-arena}"
VENV_DIR="$CACHE_DIR/venv"
TOOLCHAIN_DIR="$CACHE_DIR/rust-1.97.0"
PROJECT_ARG="${1:-}"
SMOKE_DIR=""
REQUIREMENTS=""

if [[ "$#" -gt 1 ]]; then
  echo "Usage: $0 [PROJECT_DIR]" >&2
  echo "No argument runs the committed Arena offline smoke project." >&2
  exit 2
fi

python3 - <<'PY'
import platform
import sys
if sys.version_info < (3, 11) or sys.version_info >= (3, 15):
    raise SystemExit("Python 3.11–3.14 is supported (tomllib is used by the vendoring helper and zstandard wheels are hash-pinned).")
if platform.system() != "Linux" or platform.machine().lower() not in {"x86_64", "amd64"}:
    raise SystemExit("This bootstrap targets Arena's Linux x86_64 environment only.")
PY
mkdir -p "$CACHE_DIR"
SYSTEM_TAR="$(command -v tar || true)"
if [[ -z "$SYSTEM_TAR" || "$SYSTEM_TAR" == "$VENV_DIR/bin/tar" ]]; then
  for candidate in /usr/bin/tar /bin/tar; do
    if [[ -x "$candidate" && "$candidate" != "$VENV_DIR/bin/tar" ]]; then SYSTEM_TAR="$candidate"; break; fi
  done
fi
[[ -n "$SYSTEM_TAR" && -x "$SYSTEM_TAR" ]] || { echo "System tar is required." >&2; exit 1; }

if [[ ! -x "$VENV_DIR/bin/python" ]]; then
  python3 -m venv "$VENV_DIR"
fi
# shellcheck disable=SC1091
source "$VENV_DIR/bin/activate"

REQUIREMENTS="$(mktemp "$CACHE_DIR/arena-toolchain-requirements.XXXXXX")"
trap '[[ -z "$REQUIREMENTS" ]] || rm -f "$REQUIREMENTS"; [[ -z "$SMOKE_DIR" ]] || rm -rf "$SMOKE_DIR"' EXIT
cat > "$REQUIREMENTS" <<'REQ'
arena-rust-toolchain==1.97.0 \
    --hash=sha256:6e6b05c89b97bafaf1cbf57d3a47acf56a526646bb60569211f889e109ce1153
arena-rust-toolchain-data1==1.97.0 \
    --hash=sha256:d449884dec227a6e11a05f234b077173ec8577e6e721526ed8f0c938aeec9459
arena-rust-toolchain-data2==1.97.0 \
    --hash=sha256:8d141cae480e2ced3a37b679a7f45f39db93f8c770459aef875a397bfadfb4b7
arena-rust-toolchain-data3==1.97.0 \
    --hash=sha256:3a072ae64760773ea6b71dc8cc25c824bdc2d663b26e8dda5814bdaeb39147d7
zstandard==0.26.0 \
    --hash=sha256:419d5f49c3953c9b2989b2bfc105db06e7f0537546384ef0b8be158f5b24adf4 \
    --hash=sha256:9ee8f2c780ebbb80bc8e801f27a75d47a9472a278fc2135cca7cec4656e53b34 \
    --hash=sha256:11a4300b83d33dc531e33f2680750ed336af385c0b8a28152aa8b05cdfd92e82 \
    --hash=sha256:a09cc4fdc5551e8bd28a560f74f294ec484b42c2d26de9dd14c9ae5782ab207c
REQ

# The pins and hashes make the downloaded wheels reproducible; no sdists or dependencies are accepted.
python -m pip install --disable-pip-version-check --only-binary=:all: --no-deps --require-hashes -r "$REQUIREMENTS"

# This PyPI release has data1..3, but its installer also imports missing data4.
python - <<'PY'
from importlib.util import find_spec
from pathlib import Path
import arena_rust_toolchain._install as installer
for module in ("arena_rust_toolchain_data1", "arena_rust_toolchain_data2", "arena_rust_toolchain_data3"):
    if find_spec(module) is None:
        raise SystemExit(f"Pinned companion package missing: {module}")
path = Path(installer.__file__)
source = path.read_text(encoding="utf-8")
missing = '    "arena_rust_toolchain_data4",\n'
if missing in source:
    path.write_text(source.replace(missing, ""), encoding="utf-8")
elif "arena_rust_toolchain_data4" in source:
    raise SystemExit("Unexpected data4 installer format; inspect package before continuing")
PY

# Provide the zstd command expected by the upstream installer using the pinned Python module.
cat > "$VENV_DIR/bin/zstd" <<'ZSTD'
#!/usr/bin/env python3
import shutil
import sys
import zstandard
with zstandard.ZstdDecompressor().stream_reader(sys.stdin.buffer) as source:
    shutil.copyfileobj(source, sys.stdout.buffer)
ZSTD
chmod 0755 "$VENV_DIR/bin/zstd"
if "$SYSTEM_TAR" --help 2>&1 | grep -q -- '--warning'; then
  cat > "$VENV_DIR/bin/tar" <<TAR
#!/bin/sh
exec "$SYSTEM_TAR" --warning=no-unknown-keyword "\$@"
TAR
  chmod 0755 "$VENV_DIR/bin/tar"
fi
export PATH="$VENV_DIR/bin:$PATH"

RUSTC="$(find "$TOOLCHAIN_DIR" -path '*/bin/rustc' -print -quit 2>/dev/null || true)"
if [[ -z "$RUSTC" ]]; then
  echo "Installing pinned Rust toolchain (first run downloads about 302 MB from PyPI)…" >&2
  python - "$TOOLCHAIN_DIR" <<'PY'
import sys
import arena_rust_toolchain as toolchain
print(toolchain.install(sys.argv[1]))
PY
  RUSTC="$(find "$TOOLCHAIN_DIR" -path '*/bin/rustc' -print -quit)"
fi
if [[ -z "$RUSTC" ]]; then
  echo "Could not locate rustc in the extracted toolchain." >&2
  exit 1
fi
export PATH="$(dirname "$RUSTC"):$PATH"
RUSTC_VERSION="$(rustc --version)"
[[ "$RUSTC_VERSION" == rustc\ 1.97.0\ * ]] || { echo "Expected pinned rustc 1.97.0, found: $RUSTC_VERSION" >&2; exit 1; }
printf '%s\n' "$RUSTC_VERSION"
cargo --version

if [[ -n "$PROJECT_ARG" ]]; then
  PROJECT_DIR="$(cd -- "$PROJECT_ARG" && pwd)"
  [[ -f "$PROJECT_DIR/Cargo.toml" ]] || { echo "No Cargo.toml in $PROJECT_DIR" >&2; exit 2; }
  [[ -f "$PROJECT_DIR/Cargo.lock" ]] || { echo "No Cargo.lock in $PROJECT_DIR" >&2; exit 2; }
else
  SMOKE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cratevault-arena-smoke.XXXXXX")"
  cp -R "$ROOT_DIR/tests/arena-smoke/." "$SMOKE_DIR/"
  PROJECT_DIR="$SMOKE_DIR"
fi

python3 "$ROOT_DIR/scripts/vendor_from_cratevault.py" \
  --crates-dir "$ROOT_DIR/crates" \
  --project-dir "$PROJECT_DIR"
(
  cd "$PROJECT_DIR"
  cargo build --locked --offline
  if [[ -z "$PROJECT_ARG" ]]; then
    cargo run --locked --offline
  fi
)
