import hashlib
import io
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/check-backup-archive.py"
DUMPS = ("roles.sql", "schema.sql", "data.sql")


@unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "age tools required")
class BackupArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.identity = self.root / "identity.txt"
        self.archive = self.root / "fixture.tar.gz.age"
        self.recipient = self.make_identity(self.identity)

    def make_identity(self, path):
        subprocess.run(["age-keygen", "-o", str(path)], capture_output=True, check=True)
        return subprocess.check_output(["age-keygen", "-y", str(path)], text=True).strip()

    def encrypt(self, names=DUMPS, *, empty=None, link=None):
        compressed = io.BytesIO()
        with tarfile.open(fileobj=compressed, mode="w:gz") as archive:
            for name in names:
                info = tarfile.TarInfo(name)
                if name == link:
                    info.type = tarfile.SYMTYPE
                    info.linkname = "other"
                    archive.addfile(info)
                else:
                    content = b"" if name == empty else b"-- fixture data, never extract\n"
                    info.size = len(content)
                    archive.addfile(info, io.BytesIO(content))
        subprocess.run(
            ["age", "--encrypt", "--recipient", self.recipient, "--output", str(self.archive)],
            input=compressed.getvalue(), capture_output=True, check=True,
        )

    def check(self, *, expected=None, identity=None):
        digest = expected if expected is not None else hashlib.sha256(self.archive.read_bytes()).hexdigest()
        return subprocess.run(
            [sys.executable, str(SCRIPT), str(self.archive), "--identity", str(identity or self.identity), "--sha256", digest],
            text=True, capture_output=True,
        )

    def test_verifies_valid_encrypted_fixture_without_extraction(self):
        self.encrypt()
        result = self.check()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Backup archive verified", result.stdout)
        self.assertCountEqual(self.root.iterdir(), (self.archive, self.identity))

    def test_rejects_bad_digest_and_wrong_identity(self):
        self.encrypt()
        wrong_identity = self.root / "wrong-key.txt"
        self.make_identity(wrong_identity)
        for result in (self.check(expected="0" * 64), self.check(identity=wrong_identity)):
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")

    def test_rejects_missing_extra_duplicate_empty_and_symlink_entries(self):
        cases = (
            dict(names=DUMPS[:2]),
            dict(names=(*DUMPS, "extra.sql")),
            dict(names=(*DUMPS, DUMPS[0])),
            dict(empty="data.sql"),
            dict(link="data.sql"),
        )
        for options in cases:
            with self.subTest(**options):
                self.archive.unlink(missing_ok=True)
                self.encrypt(**options)
                result = self.check()
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, "")

    def test_rejects_incomplete_ciphertext_even_with_its_matching_digest(self):
        self.encrypt()
        self.archive.write_bytes(self.archive.read_bytes()[:-1])
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
