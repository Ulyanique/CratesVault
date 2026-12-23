import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
import sys
import tarfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from vendor_from_cratevault import VendorError, prepare_vendor  # noqa: E402


class VendorFromCrateVaultTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="cratevault-vendor-script-test-")
        self.root = Path(self.temp.name)
        self.project = self.root / "project"
        self.crates = self.root / "CrateVault" / "crates"
        self.project.mkdir()
        self.crates.mkdir(parents=True)
        self.name = "fixture-crate"
        self.version = "1.2.3"
        self.package_dir = self.root / "package" / f"{self.name}-{self.version}"
        (self.package_dir / "src").mkdir(parents=True)
        (self.package_dir / "Cargo.toml").write_text(
            '[package]\nname = "fixture-crate"\nversion = "1.2.3"\nedition = "2021"\n',
            encoding="utf-8",
        )
        (self.package_dir / "src" / "lib.rs").write_text("pub fn answer() -> u8 { 42 }\n", encoding="utf-8")
        archive = self.crates / self.name / f"{self.version}.crate"
        archive.parent.mkdir(parents=True)
        with tarfile.open(archive, "w:gz") as tar:
            tar.add(self.package_dir, arcname=f"{self.name}-{self.version}")
        self.checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
        self.lock = self.project / "Cargo.lock"
        self.write_lock()

    def tearDown(self):
        self.temp.cleanup()

    def write_lock(self, source="registry+https://github.com/rust-lang/crates.io-index", checksum=None):
        checksum = checksum or self.checksum
        self.lock.write_text(
            'version = 4\n\n[[package]]\n'
            f'name = "{self.name}"\nversion = "{self.version}"\n'
            f'source = "{source}"\nchecksum = "{checksum}"\n',
            encoding="utf-8",
        )

    def test_builds_directory_source_from_verified_local_archive(self):
        count = prepare_vendor(self.project, self.crates, self.lock)
        self.assertEqual(count, 1)
        vendor_pkg = self.project / "vendor" / f"{self.name}-{self.version}"
        manifest = json.loads((vendor_pkg / ".cargo-checksum.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["package"], self.checksum)
        self.assertIn("src/lib.rs", manifest["files"])
        self.assertIn('directory = "vendor"', (self.project / ".cargo" / "config.toml").read_text(encoding="utf-8"))
        self.assertIn("offline = true", (self.project / ".cargo" / "config.toml").read_text(encoding="utf-8"))

    def test_rejects_checksum_mismatch_before_writing_vendor(self):
        self.write_lock(checksum="0" * 64)
        with self.assertRaisesRegex(VendorError, "checksum mismatch"):
            prepare_vendor(self.project, self.crates, self.lock)
        self.assertFalse((self.project / "vendor").exists())

    def test_refuses_non_crates_io_sources(self):
        self.write_lock(source="git+https://github.com/example/repo#abc123")
        with self.assertRaisesRegex(VendorError, "non-crates.io"):
            prepare_vendor(self.project, self.crates, self.lock)
        self.assertFalse((self.project / "vendor").exists())

    def test_rejects_archive_path_traversal(self):
        archive = self.crates / self.name / f"{self.version}.crate"
        with tarfile.open(archive, "w:gz") as tar:
            entry = tarfile.TarInfo(f"{self.name}-{self.version}/../escaped.txt")
            payload = b"must not be extracted"
            entry.size = len(payload)
            tar.addfile(entry, io.BytesIO(payload))
        self.write_lock(checksum=hashlib.sha256(archive.read_bytes()).hexdigest())
        with self.assertRaisesRegex(VendorError, "Unsafe path"):
            prepare_vendor(self.project, self.crates, self.lock)
        self.assertFalse((self.project / "vendor").exists())
        self.assertFalse((self.root / "escaped.txt").exists())

    def test_does_not_overwrite_existing_cargo_config(self):
        config = self.project / ".cargo" / "config.toml"
        config.parent.mkdir()
        config.write_text("# preserve this file\n", encoding="utf-8")
        with self.assertRaisesRegex(VendorError, "Refusing to overwrite"):
            prepare_vendor(self.project, self.crates, self.lock)
        self.assertEqual(config.read_text(encoding="utf-8"), "# preserve this file\n")


if __name__ == "__main__":
    unittest.main()
