import hashlib
import io
import json
import os
from functools import partial
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

from deployment.scripts import azure
from voice_clone_manifest import ARTIFACTS, CODEC_REVISION, VIE_REVISION, model_prefix, verify_manifest
from voice_runtime import cache_model_file, install


def install_fake_wheel(machine, target, *args):
    target.mkdir(exist_ok=True)
    (target / "native.so").write_bytes(b"\x7fELF\x02\x01" + bytes(12) + machine)


class DeploymentTests(unittest.TestCase):
    def test_source_hash_tracks_deployment_inputs_only_under_checkout(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / "local" / "project"
            paths = [root / name for name in ("backend/main.py", "deployment/template.yaml",
                                              "frontend/infra/web.yaml", "deployment/local/voices.json")]
            for path in paths:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"original")
            with patch.object(azure, "ROOT", root):
                original = azure.source_hash()
                paths[-1].write_bytes(b"local only")
                self.assertEqual(azure.source_hash(), original)
                for path in paths[:-1]:
                    with self.subTest(path=path):
                        path.write_bytes(b"change")
                        self.assertNotEqual(azure.source_hash(), original)
                        path.write_bytes(b"original")

    def test_vieneu_runtime_stays_outside_lambda_layer(self):
        x86_64 = partial(install_fake_wheel, b"\x3e\x00")
        with tempfile.TemporaryDirectory() as folder, patch.object(azure, "install_linux", x86_64), \
                patch.object(azure, "aws") as aws, \
                azure.packaged_template(Path(folder), voice_clone=("bucket", "prefix", {})) as template:
            layer = template.parent / "voice_clone_layer"
            child = template.with_name("tts.yaml").read_text(encoding="utf-8")
            self.assertIn("ContentUri: " + json.dumps(str(layer)), child)
            self.assertFalse(list(layer.rglob("*.so")))
            archive = template.parent / "runtime.zip"
            with zipfile.ZipFile(archive) as bundle:
                self.assertEqual(bundle.namelist(), ["native.so"])
            sha = hashlib.sha256(archive.read_bytes()).hexdigest()
            self.assertIn(f"s3://bucket/prefix/runtime/{sha}.zip", aws.call_args.args)
            self.assertIn(sha, (layer / "python/tts_vieneu_runtime.py").read_text())

    def test_runtime_rejects_arm64_wheel_before_upload(self):
        arm64 = partial(install_fake_wheel, b"\xb7\x00")
        with tempfile.TemporaryDirectory() as folder, patch.object(azure, "install_linux", arm64), \
                patch.object(azure, "aws") as aws:
            stage = Path(folder)
            with self.assertRaisesRegex(ValueError, "Sai kiến trúc"):
                azure.stage_runtime(stage, stage / "layer", "bucket", "prefix", {})
            aws.assert_not_called()

    def test_live_flag_is_only_valid_for_plan(self):
        with patch.object(sys, "argv", ["azure.py", "status", "--enable-live"]), \
                patch.object(azure, "SYDNEY_ACCOUNT", ""), patch.object(azure, "status") as status, \
                patch("sys.stderr", new_callable=io.StringIO), self.assertRaises(SystemExit) as error:
            azure.main()
        self.assertEqual(error.exception.code, 2)
        status.assert_not_called()

    def test_sync_token_replaces_only_with_valid_router_value(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(azure, "aws") as aws:
            path = Path(folder) / "token"
            with patch.multiple(azure, STATE_DIR=Path(folder), TOKEN_PATH=path):
                aws.return_value = {"Environment": {"Variables": {"DEMO_TOKEN": "a" * 48}}}
                azure.sync_token()
                if os.name == "posix":
                    self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                aws.return_value = {}
                with self.assertRaises(ValueError):
                    azure.sync_token()
                self.assertEqual(path.read_text(), "a" * 48)

    def test_sydney_update_skips_model_even_when_previously_enabled(self):
        stack = {"StackStatus": "UPDATE_COMPLETE", "Parameters": [
            {"ParameterKey": "VoiceCloneEnabled", "ParameterValue": "true"},
            {"ParameterKey": "GeminiTtsEnabled", "ParameterValue": "true"}]}
        with patch.object(azure, "read_state", return_value={"region": "eastasia"}), \
                patch.object(azure, "registry_matches"), patch.object(azure, "current_stack", return_value=stack), \
                patch.object(azure, "clone_model_ready") as model, patch.object(azure, "aws", side_effect=StopIteration):
            with self.assertRaises(StopIteration):
                azure.plan(voice_clone="false")
            model.assert_not_called()

    def test_vieneu_manifest(self):
        prefix = model_prefix("/voice-clone/vieneu-3.8.4/")
        for invalid in ("", "../model", "other//model", "s3://bucket/foo"):
            with self.assertRaises(ValueError):
                model_prefix(invalid)
        files = [{"key": f"{prefix}/{folder}/{name}", "sha256": sha or "a" * 64, "bytes": 1}
                 for folder, items in ARTIFACTS.items() for name, sha in items.items()]
        ready = dict(modelRevision=VIE_REVISION, codecRevision=CODEC_REVISION, files=files)
        self.assertEqual(verify_manifest(ready, prefix), files)
        for bad in (files[:-1], files[:-1] + files[:1], [dict(files[0], bytes=0), *files[1:]]):
            with self.assertRaises(ValueError):
                verify_manifest(dict(ready, files=bad), prefix)
        with self.assertRaises(ValueError):
            verify_manifest(ready, "wrong")
        for malformed in ([], dict(ready, files=[None, *files[1:]]), dict(ready, files=[dict(files[0], key=[]), *files[1:]])):
            with self.assertRaises(ValueError):
                verify_manifest(malformed, prefix)

    def test_s3_model_preflight_rejects_missing_checksum_metadata(self):
        prefix = "voice-clone/vieneu-3.8.4"
        files = [{"key": f"{prefix}/{folder}/{name}", "sha256": sha or "a" * 64, "bytes": 1}
                 for folder, items in ARTIFACTS.items() for name, sha in items.items()]
        ready = dict(modelRevision=VIE_REVISION, codecRevision=CODEC_REVISION, files=files)
        stack = {"Outputs": [{"OutputKey": "JobsBucketName", "OutputValue": "private-jobs"}]}
        responses = [{"Body": io.BytesIO(json.dumps(ready).encode())}, {"ContentLength": 1}]
        with patch.object(azure, "aws", side_effect=responses), self.assertRaisesRegex(ValueError, "không khớp manifest"):
            azure.clone_model_ready(stack, prefix)

    def test_partial_or_corrupt_model_is_not_promoted_to_cache(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "model.onnx"
            expected = hashlib.sha256(b"valid").hexdigest()
            client = Mock()
            client.head_object.return_value = {"ContentLength": 5}

            def incomplete(bucket, key, filename, **kwargs):
                Path(filename).write_bytes(b"part")
                raise OSError("network interrupted")

            client.download_file.side_effect = incomplete
            with self.assertRaises(OSError):
                cache_model_file(client, "bucket", "key", path, expected)
            self.assertEqual(list(path.parent.iterdir()), [])
            client.download_file.side_effect = lambda bucket, key, filename, **kwargs: Path(filename).write_bytes(b"wrong")
            with self.assertRaisesRegex(ValueError, "Checksum"):
                cache_model_file(client, "bucket", "key", path, expected)
            self.assertEqual(list(path.parent.iterdir()), [])
            client.download_file.side_effect = lambda bucket, key, filename, **kwargs: Path(filename).write_bytes(b"valid")
            for _ in range(2):
                cache_model_file(client, "bucket", "key", path, expected)
            self.assertEqual(path.read_bytes(), b"valid")
            self.assertEqual(client.download_file.call_count, 3)

    def test_runtime_verified_before_load_and_cached(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ), patch.object(sys, "path", sys.path.copy()):
            cache = Path(folder)
            archive = cache / "test.zip"
            with zipfile.ZipFile(archive, "w") as bundle:
                bundle.writestr("module.py", "pass")
            client = Mock()
            client.head_object.return_value = {"ContentLength": archive.stat().st_size}
            client.download_file.side_effect = lambda bucket, key, path, **kwargs: shutil.copyfile(archive, path)
            with patch("voice_runtime.shutil.disk_usage", return_value=Mock(free=0)):
                with self.assertRaises(OSError):
                    install(client, "bucket", "prefix", "0" * 64, cache)
                client.download_file.assert_not_called()
            with self.assertRaises(ValueError):
                install(client, "bucket", "prefix", "0" * 64, cache)
            self.assertFalse(list(cache.glob("vieneu-*")))
            sha = hashlib.sha256(archive.read_bytes()).hexdigest()
            for _ in range(2):
                install(client, "bucket", "prefix", sha, cache)
            self.assertEqual(client.download_file.call_count, 2)
            self.assertEqual((Path(sys.path[0]) / "module.py").read_text(), "pass")
