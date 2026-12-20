"""Load only the Linux bundle pinned by the deployed Lambda layer."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import zipfile


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def install(client, bucket, prefix, digest, cache=Path("/tmp")):
    runtime = cache / f"vieneu-{digest}"
    if not runtime.exists():
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            archive = Path(tmp) / "runtime.zip"
            client.download_file(bucket, f"{prefix}/runtime/{digest}.zip", str(archive))
            if sha256(archive) != digest:
                raise ValueError("Checksum runtime VieNeu không khớp")
            with zipfile.ZipFile(archive) as bundle:
                bundle.extractall(Path(tmp) / "python")
            (Path(tmp) / "python").rename(runtime)
    os.environ["NUMBA_CACHE_DIR"] = str(cache / "numba-cache")
    os.environ["XDG_CACHE_HOME"] = str(cache / "cache")
    if str(runtime) not in sys.path:
        sys.path.insert(0, str(runtime))
