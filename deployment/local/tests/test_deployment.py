import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

from deployment.scripts import azure
from voice_clone_manifest import ARTIFACTS, CODEC_REVISION, VIE_REVISION, model_prefix, verify_manifest
from voice_runtime import install


class DeploymentTests(unittest.TestCase):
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

    def test_runtime_verified_before_load_and_cached(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ), patch.object(sys, "path", sys.path.copy()):
            cache = Path(folder)
            archive = cache / "test.zip"
            with zipfile.ZipFile(archive, "w") as bundle:
                bundle.writestr("module.py", "pass")
            client = Mock()
            client.download_file.side_effect = lambda bucket, key, path: shutil.copyfile(archive, path)
            with self.assertRaises(ValueError):
                install(client, "bucket", "prefix", "0" * 64, cache)
            self.assertFalse(list(cache.glob("vieneu-*")))
            sha = hashlib.sha256(archive.read_bytes()).hexdigest()
            for _ in range(2):
                install(client, "bucket", "prefix", sha, cache)
            self.assertEqual(client.download_file.call_count, 2)
            self.assertEqual((Path(sys.path[0]) / "module.py").read_text(), "pass")
