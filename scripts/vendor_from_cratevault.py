#!/usr/bin/env python3
"""Build a Cargo directory source from CrateVault's cached .crate files.

Run this in a Rust project that already has Cargo.lock. The script does not
contact crates.io or GitHub and refuses incomplete, mismatched, or unsafe input.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import tarfile
import tempfile
import tomllib
from pathlib import Path, PurePosixPath

CRATES_IO_SOURCES = {
    "registry+https://github.com/rust-lang/crates.io-index",
    "sparse+https://index.crates.io/",
}
SAFE_PART = re.compile(r"^[A-Za-z0-9_+.-]+$")


class VendorError(Exception):
    pass


def sha256_file(file: Path) -> str:
    digest = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def extract_crate(archive: Path, destination: Path, expected_root: str, package_checksum: str) -> None:
    file_hashes: dict[str, str] = {}
    with tarfile.open(archive, mode="r:gz") as tar:
        members = tar.getmembers()
        if not members:
            raise VendorError(f"Empty crate archive: {archive}")
        for member in members:
            member_path = PurePosixPath(member.name)
            if member_path.is_absolute() or ".." in member_path.parts or not member_path.parts:
                raise VendorError(f"Unsafe path in {archive.name}: {member.name}")
            if member_path.parts[0] != expected_root:
                raise VendorError(f"Unexpected top-level path in {archive.name}: {member.name}")
            if not (member.isdir() or member.isfile()):
                raise VendorError(f"Refusing non-regular archive entry in {archive.name}: {member.name}")
            relative_parts = member_path.parts[1:]
            if not relative_parts:
                continue
            output = destination.joinpath(*relative_parts)
            if member.isdir():
                output.mkdir(parents=True, exist_ok=True)
                continue
            output.parent.mkdir(parents=True, exist_ok=True)
            source = tar.extractfile(member)
            if source is None:
                raise VendorError(f"Could not read archive entry: {member.name}")
            digest = hashlib.sha256()
            with source, output.open("xb") as target:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    digest.update(block)
                    target.write(block)
            output.chmod(member.mode & 0o777)
            file_hashes[PurePosixPath(*relative_parts).as_posix()] = digest.hexdigest()

    if not (destination / "Cargo.toml").is_file():
        raise VendorError(f"{archive.name} does not contain Cargo.toml at its package root")
    checksum_manifest = {"files": dict(sorted(file_hashes.items())), "package": package_checksum}
    (destination / ".cargo-checksum.json").write_text(
        json.dumps(checksum_manifest, separators=(",", ":"), sort_keys=True) + "\n",
        encoding="utf-8",
    )


def load_locked_packages(lockfile: Path) -> list[dict[str, str]]:
    try:
        data = tomllib.loads(lockfile.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as error:
        raise VendorError(f"Cannot read Cargo.lock: {error}") from error

    packages: dict[tuple[str, str], dict[str, str]] = {}
    for item in data.get("package", []):
        source = item.get("source")
        if source is None:
            continue  # Workspace/path packages are supplied by the project itself.
        if source not in CRATES_IO_SOURCES:
            raise VendorError(f"Unsupported non-crates.io lockfile source: {item.get('name')} {item.get('version')} ({source})")
        name, version, checksum = item.get("name"), item.get("version"), item.get("checksum")
        if not isinstance(name, str) or not isinstance(version, str) or not isinstance(checksum, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", checksum):
            raise VendorError(f"Invalid name/version/checksum in Cargo.lock package: {item!r}")
        if not SAFE_PART.fullmatch(name) or not SAFE_PART.fullmatch(version) or name in {".", ".."} or version in {".", ".."}:
            raise VendorError(f"Unsafe package name or version in Cargo.lock: {name!r} {version!r}")
        key = (name, version)
        record = {"name": name, "version": version, "checksum": checksum.lower()}
        previous = packages.get(key)
        if previous and previous["checksum"] != record["checksum"]:
            raise VendorError(f"Conflicting lockfile checksums for {name} {version}")
        packages[key] = record
    if not packages:
        raise VendorError("Cargo.lock contains no crates.io registry packages")
    return sorted(packages.values(), key=lambda package: (package["name"].casefold(), package["version"]))


def prepare_vendor(project: Path, crates_dir: Path, lockfile: Path) -> int:
    project = project.resolve()
    crates_dir = crates_dir.resolve()
    lockfile = lockfile.resolve()
    vendor_dir = project / "vendor"
    cargo_dir = project / ".cargo"
    config_file = cargo_dir / "config.toml"
    if vendor_dir.exists() or vendor_dir.is_symlink():
        raise VendorError(f"Refusing to overwrite existing {vendor_dir}")
    if config_file.exists() or config_file.is_symlink():
        raise VendorError(f"Refusing to overwrite existing {config_file}; merge the source settings manually")

    packages = load_locked_packages(lockfile)
    for package in packages:
        archive = crates_dir / package["name"] / f'{package["version"]}.crate'
        if not archive.is_file():
            raise VendorError(f"Missing from the local CrateVault checkout: {package['name']} {package['version']} ({archive})")
        actual = sha256_file(archive)
        if actual != package["checksum"]:
            raise VendorError(f"Cargo.lock checksum mismatch for {package['name']} {package['version']}: expected {package['checksum']}, got {actual}")

    stage = Path(tempfile.mkdtemp(prefix=".cratevault-vendor-", dir=project))
    staged_vendor = stage / "vendor"
    staged_vendor.mkdir()
    try:
        for package in packages:
            name, version = package["name"], package["version"]
            archive = crates_dir / name / f"{version}.crate"
            destination = staged_vendor / f"{name}-{version}"
            destination.mkdir()
            extract_crate(archive, destination, f"{name}-{version}", package["checksum"])

        (stage / "config.toml").write_text(
            '[source.crates-io]\nreplace-with = "vendored-sources"\n\n'
            '[source.vendored-sources]\ndirectory = "vendor"\n\n'
            '[net]\noffline = true\n',
            encoding="utf-8",
        )
        os.replace(staged_vendor, vendor_dir)
        cargo_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.replace(stage / "config.toml", config_file)
        except Exception:
            shutil.rmtree(vendor_dir, ignore_errors=True)
            raise
    finally:
        shutil.rmtree(stage, ignore_errors=True)
    return len(packages)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--crates-dir", required=True, type=Path, help="Path to the cloned CrateVault repository's crates/ folder")
    parser.add_argument("--project-dir", type=Path, default=Path.cwd(), help="Cargo project root (default: current directory)")
    parser.add_argument("--lockfile", type=Path, default=None, help="Cargo.lock path (default: PROJECT_DIR/Cargo.lock)")
    args = parser.parse_args()
    project = args.project_dir.resolve()
    lockfile = (args.lockfile or project / "Cargo.lock").resolve()
    try:
        count = prepare_vendor(project, args.crates_dir, lockfile)
    except VendorError as error:
        parser.exit(2, f"Error: {error}\n")
    print(f"Prepared vendor/ for {count} locked crates.io packages from local archives.")
    print("Check that Cargo.lock and project sources are present, then run: cargo build --locked --offline")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
