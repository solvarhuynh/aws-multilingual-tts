import unittest
from unittest.mock import patch

from deployment.scripts import publish_voice_samples as samples


class VoiceSamplesTests(unittest.TestCase):
    def test_polly_catalog_and_bounded_sample_inputs(self):
        selected = samples.choices(True, ["polly/en-US/Joanna"])
        self.assertEqual(len(selected), 7)
        self.assertIn(("polly", "ko-KR", "Seoyeon"), selected)
        for invalid in ("azure/vi-VN/../voice", "vieneu/vi-VN/profile"):
            with self.assertRaises(ValueError):
                samples.choices(False, [invalid])

    def test_publish_skips_existing_and_writes_cacheable_mp3_without_acl(self):
        # Ten MPEG-1 Layer III frames at 128 kb/s, 44.1 kHz, with silent payload.
        audio = (bytes.fromhex("fffb90c4") + bytes(413)) * 10
        selected = [("polly", "en-US", "Joanna"), ("polly", "en-US", "Joey")]
        responses = [{"ContentType": "audio/mpeg", "ContentLength": len(audio)}, samples.azure.AwsError("404", ""), {}]
        with patch.object(samples, "render", return_value=audio) as render, patch.object(samples.azure, "aws", side_effect=responses) as aws:
            samples.publish("test-account", "web-bucket", selected)
        render.assert_called_once_with("polly", "en-US", "Joey")
        self.assertEqual(aws.call_args.args, ("s3", "put_object"))
        request = aws.call_args.kwargs["payload"]
        self.assertEqual(request["Key"], "voice-samples/v1/polly/en-US/Joey.mp3")
        self.assertEqual(request["IfNoneMatch"], "*")
        self.assertEqual(request["ContentType"], "audio/mpeg")
        self.assertNotIn("ACL", request)

    def test_s3_access_denied_never_calls_provider(self):
        with patch.object(samples, "render") as render, patch.object(samples.azure, "aws", side_effect=samples.azure.AwsError("403", "")):
            with self.assertRaises(samples.azure.AwsError):
                samples.publish("test-account", "web-bucket", [("polly", "en-US", "Joanna")])
        render.assert_not_called()
