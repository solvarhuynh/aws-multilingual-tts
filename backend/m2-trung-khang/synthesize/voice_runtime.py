"""Load only the Linux bundle pinned by the deployed Lambda layer."""
import errno
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def require_space(path, size):
    if shutil.disk_usage(path).free < size:
        raise OSError(errno.ENOSPC, "Không đủ dung lượng tạm cho VieNeu")


def download(client, bucket, key, path):
    from boto3.s3.transfer import TransferConfig

    size = client.head_object(Bucket=bucket, Key=key)["ContentLength"]
    require_space(path.parent, size)
    client.download_file(bucket, key, str(path), Config=TransferConfig(num_download_attempts=2, max_concurrency=2))


def cache_model_file(client, bucket, key, path, expected):
    if path.is_file() and sha256(path) == expected:
        return
    path.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        partial = Path(tmp) / path.name
        download(client, bucket, key, partial)
        if sha256(partial) != expected:
            raise ValueError("Checksum model VieNeu không khớp")
        partial.replace(path)


def install(client, bucket, prefix, digest, cache=Path("/tmp")):
    runtime = cache / f"vieneu-{digest}"
    if not runtime.exists():
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            archive = Path(tmp) / "runtime.zip"
            download(client, bucket, f"{prefix}/runtime/{digest}.zip", archive)
            if sha256(archive) != digest:
                raise ValueError("Checksum runtime VieNeu không khớp")
            with zipfile.ZipFile(archive) as bundle:
                require_space(archive.parent, sum(item.file_size for item in bundle.infolist()))
                bundle.extractall(Path(tmp) / "python")
            (Path(tmp) / "python").rename(runtime)
    os.environ["NUMBA_CACHE_DIR"] = str(cache / "numba-cache")
    os.environ["XDG_CACHE_HOME"] = str(cache / "cache")
    if str(runtime) not in sys.path:
        sys.path.insert(0, str(runtime))
