#!/usr/bin/env python3
"""Verify an encrypted Cueory backup archive without extracting its SQL."""

import argparse
import gzip
import hashlib
import hmac
import re
import subprocess
import sys
import tarfile
from pathlib import Path

DUMPS = frozenset(("roles.sql", "schema.sql", "data.sql"))
CHUNK_SIZE = 64 * 1024


class BackupCheckError(Exception):
    """A failure that is safe to report without displaying backup contents."""


def verify_members(decrypted):
    seen = set()
    with gzip.GzipFile(fileobj=decrypted) as compressed:
        with tarfile.open(fileobj=compressed, mode="r|") as archive:
            for member in archive:
                if member.name not in DUMPS or member.name in seen:
                    raise BackupCheckError("the archive has unexpected or duplicate entries")
                if not member.isfile() or member.size == 0:
                    raise BackupCheckError("every dump must be a non-empty regular file")
                seen.add(member.name)
        # tar can stop before the gzip trailer. Read to EOF so gzip verifies its checksum
        # and age authenticates the complete encrypted stream before we report success.
        while compressed.read(CHUNK_SIZE):
            pass
    if seen != DUMPS:
        raise BackupCheckError("the archive is missing one or more expected dumps")


def verify_backup(archive_path, identity_path, expected_sha256):
    if not re.fullmatch(r"[a-fA-F0-9]{64}", expected_sha256):
        raise BackupCheckError("provide the 64-character SHA-256 from the backup run")
    # Hash and decrypt the same open file, even if its pathname changes during the check.
    with archive_path.open("rb") as encrypted:
        actual = hashlib.file_digest(encrypted, "sha256").hexdigest()
        if not hmac.compare_digest(actual, expected_sha256.lower()):
            raise BackupCheckError("the encrypted file does not match the expected SHA-256")
        encrypted.seek(0)
        with subprocess.Popen(
            ["age", "--decrypt", "--identity", str(identity_path.resolve())],
            stdin=encrypted,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        ) as age:
            try:
                verify_members(age.stdout)
            except (OSError, EOFError, tarfile.TarError) as error:
                raise BackupCheckError("decryption failed or the archive could not be read") from error
            finally:
                # On an early parse failure, closing the pipe lets age exit rather than
                # blocking on a consumer that has already stopped reading.
                age.stdout.close()
            if age.wait() != 0:
                raise BackupCheckError("age could not authenticate the complete archive")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="downloaded .tar.gz.age file")
    parser.add_argument("--identity", type=Path, required=True, help="local age key file")
    parser.add_argument("--sha256", required=True, help="expected SHA-256 from the backup run")
    args = parser.parse_args()
    try:
        verify_backup(args.archive, args.identity, args.sha256)
    except BackupCheckError as error:
        print(f"Backup check failed: {error}.", file=sys.stderr)
        return 1
    except FileNotFoundError:
        print("Backup check failed: the encrypted file or age executable was not found.", file=sys.stderr)
        return 1
    except OSError:
        print("Backup check failed: the encrypted file could not be read.", file=sys.stderr)
        return 1
    print("Backup archive verified: SHA-256, age authentication and all three encrypted dumps.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
