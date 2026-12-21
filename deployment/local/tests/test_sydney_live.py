import unittest
from unittest.mock import MagicMock, Mock, patch

from deployment.live.server import SydneySession, authenticate
from deployment.local.runtime.live import LiveError, LiveUsage


class SydneyLiveTests(unittest.TestCase):
    def authenticate(self, token):
        return authenticate({"token": token}, url="https://api.example.net", usage=LiveUsage(20),
                            read_key=self.read_key, model="gemini-3.8-live")

    def setUp(self):
        self.read_key = Mock(return_value="fixture-key")

    def test_invalid_codes_never_read_provider_key(self):
        for token in (None, "", "abc\r\n", "x" * 257):
            with self.subTest(token=token), patch.object(SydneySession, "call_api") as call, self.assertRaises(LiveError) as error:
                self.authenticate(token)
            self.assertEqual(error.exception.code, "LIVE_UNAUTHORIZED")
            call.assert_not_called()
        with patch.object(SydneySession, "call_api", return_value=(401, {})), self.assertRaises(LiveError) as error:
            self.authenticate("member-invalid")
        self.assertEqual(error.exception.code, "LIVE_UNAUTHORIZED")
        self.read_key.assert_not_called()

    def test_submit_and_poll_use_caller_access_code(self):
        with patch.object(SydneySession, "call_api", return_value=(200, {})):
            session = self.authenticate("member-fixture")
        session.http.open = MagicMock()
        response = session.http.open.return_value
        response.__enter__.return_value = response
        response.read.return_value = b'{"jobId":"sample"}'
        response.code = 202
        session.call_api("POST", "/synthesize", body={"text": "Test", "provider": "gemini"})
        session.call_api("GET", "/jobs/sample")
        self.assertEqual([call.args[0].get_header("X-demo-token") for call in session.http.open.call_args_list],
                         ["member-fixture", "member-fixture"])
        with self.assertRaises(ValueError):
            session.call_api("GET", "/history")

    def test_daily_quota_rolls_at_utc_midnight(self):
        with patch("deployment.local.runtime.live.time.time", return_value=86300) as wall_clock:
            usage = LiveUsage(1)
            ticket, _ = usage.start(50)
            usage.finish(ticket, 50)
            self.assertEqual(usage.remaining(), 10)
            wall_clock.return_value = 86401
            self.assertEqual(usage.remaining(), 60)
