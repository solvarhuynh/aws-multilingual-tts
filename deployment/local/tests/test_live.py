import base64
import io
import json
import queue
import struct
import threading
import time
import unittest
from pathlib import Path

from deployment.local.runtime import live
from deployment.local.runtime.websocket import WebSocket, WebSocketClosed, WebSocketError

ROOT = Path(__file__).resolve().parents[3]


def masked_frame(opcode, payload, *, fin=True):
    mask = b"\x01\x02\x03\x04"
    length = len(payload)
    first = (0x80 if fin else 0) | opcode
    if length < 126:
        header = bytes([first, 0x80 | length])
    elif length <= 0xFFFF:
        header = bytes([first, 0x80 | 126]) + struct.pack("!H", length)
    else:
        header = bytes([first, 0x80 | 127]) + struct.pack("!Q", length)
    body = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
    return header + mask + body


class SocketCodecTests(unittest.TestCase):
    def client(self, data):
        output = io.BytesIO()
        ws = WebSocket(io.BytesIO(data), output)
        return ws, output

    def test_reads_masked_text_and_answers_ping(self):
        ws, output = self.client(masked_frame(9, b"hi") + masked_frame(1, b'{"type":"finish"}'))
        # Ping được trả lời tự động; recv trả tiếp message văn bản kế tiếp.
        self.assertEqual(ws.recv(), (1, b'{"type":"finish"}'))
        self.assertEqual(output.getvalue(), b"\x8a\x02hi")

    def test_joins_fragmented_message(self):
        frame = masked_frame(1, b"xin ", fin=False) + masked_frame(0, "chào".encode())
        ws, _ = self.client(frame)
        self.assertEqual(ws.recv(), (1, "xin chào".encode()))

    def test_rejects_unmasked_and_oversized_frames(self):
        ws, _ = self.client(b"\x81\x02hi")
        with self.assertRaises(WebSocketError):
            ws.recv()
        ws, _ = self.client(masked_frame(1, b"x" * (64 * 1024 + 1)))
        with self.assertRaises(WebSocketError):
            ws.recv()

    def test_close_frame_raises_with_code(self):
        ws, _ = self.client(masked_frame(8, struct.pack("!H", 1000) + b"bye"))
        with self.assertRaises(WebSocketClosed) as caught:
            ws.recv()
        self.assertEqual(caught.exception.code, 1000)

    def test_server_send_encodes_lengths(self):
        output = io.BytesIO()
        ws = WebSocket(io.BytesIO(), output)
        ws.send_text("ok")
        self.assertEqual(output.getvalue(), b"\x81\x02ok")
        ws.close(1000)
        self.assertTrue(ws.closed)


class ConfigTests(unittest.TestCase):
    def start(self, **overrides):
        message = {"type": "start", "mode": "interpret", "sourceLang": "vi-VN", "targetLang": "en-US",
                   "voice": "Erinome", "context": "Cuộc họp với HCMUTE về sản phẩm Shopee Pay.", "history": []}
        message.update(overrides)
        return live.parse_start(message)

    def test_rejects_invalid_start(self):
        with self.assertRaises(live.LiveError):
            self.start(mode="chat")
        with self.assertRaises(live.LiveError):
            self.start(targetLang="vi-VN")
        with self.assertRaises(live.LiveError):
            self.start(targetLang="xx-XX")
        with self.assertRaises(live.LiveError):
            self.start(voice="UnknownVoice")

    def test_history_is_trimmed_and_cleaned(self):
        history = [{"role": "user", "text": f" câu {index} "} for index in range(20)] + [{"role": "tool", "text": "x"}]
        config = self.start(history=history)
        self.assertEqual(len(config["history"]), live.MAX_HISTORY)
        self.assertEqual(config["history"][-1]["text"], "câu 19")
        self.assertTrue(all(item["role"] == "user" for item in config["history"]))

    def test_setup_carries_voice_language_and_context_vocabulary(self):
        config = self.start()
        setup = live.live_setup("gemini-3.8-live", config)["setup"]
        self.assertEqual(setup["model"], "models/gemini-3.8-live")
        self.assertEqual(setup["generationConfig"]["responseModalities"], ["AUDIO"])
        self.assertEqual(setup["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"], "Erinome")
        transcription = setup["inputAudioTranscription"]
        self.assertEqual(transcription["languageCodes"], ["vi-VN"])
        self.assertIn("HCMUTE", transcription["customVocabulary"])
        self.assertIn("Shopee", transcription["customVocabulary"])
        self.assertIn("outputAudioTranscription", setup)
        instructions = setup["systemInstruction"]["parts"][0]["text"]
        self.assertIn("tiếng Việt", instructions)
        self.assertIn("tiếng Anh (Mỹ)", instructions)
        self.assertIn("Cuộc họp với HCMUTE", instructions)
        self.assertIn("phiên dịch trực tiếp", instructions)

    def test_assistant_prompt_differs_from_interpreter_prompt(self):
        interpret = live.system_instruction(self.start(mode="interpret"))
        assistant = live.system_instruction(self.start(mode="assistant"))
        self.assertNotEqual(interpret, assistant)
        config = self.start(mode="assistant", lang="fr-FR", targetLang="ja-JP")
        setup = live.live_setup("gemini-3.8-live", config)["setup"]
        self.assertEqual(setup["inputAudioTranscription"]["languageCodes"], ["fr-FR"])
        self.assertIn("Ngôn ngữ giao tiếp hiện tại: tiếng Pháp", setup["systemInstruction"]["parts"][0]["text"])
        self.assertNotIn("ja-JP", setup["systemInstruction"]["parts"][0]["text"])
        self.assertEqual(setup["tools"][0]["functionDeclarations"][0]["name"], "create_speech")
        self.assertNotIn("tools", live.live_setup("gemini-3.8-live", self.start())["setup"])
        self.assertIn("Trợ lý TTS", assistant)
        self.assertNotIn("Trợ lý TTS", interpret)
        self.assertIn("Dịch trọn ý", interpret)

    def test_update_message_validation_and_language_update_text(self):
        self.assertEqual(live.parse_update({"type": "update", "targetLang": "ja-JP"}), "ja-JP")
        with self.assertRaises(live.LiveError):
            live.parse_update({"type": "update", "targetLang": "fr"})
        text = live.language_update("ja-JP")
        self.assertIn("tiếng Nhật", text)
        self.assertIn("ja-JP", text)

    def test_audio_message_validation_and_rate(self):
        pcm = base64.b64encode(b"\x01\x00" * 320).decode()
        message = live.audio_message({"data": pcm, "rate": 16000}, lambda seconds: True)
        self.assertEqual(message["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000")
        with self.assertRaises(live.LiveError):
            live.audio_message({"data": pcm, "rate": 1000}, lambda seconds: True)
        with self.assertRaises(live.LiveError):
            live.audio_message({"data": "!!!", "rate": 16000}, lambda seconds: True)
        with self.assertRaises(live.LiveError):
            live.audio_message({"data": pcm, "rate": 16000}, lambda seconds: False)

    def test_transcript_merge_handles_chunks_and_snapshots(self):
        self.assertEqual(live.merge_transcript("", "Xin chào"), "Xin chào")
        self.assertEqual(live.merge_transcript("Xin chào", " bạn"), "Xin chào bạn")
        self.assertEqual(live.merge_transcript("Xin chào", "Xin chào bạn"), "Xin chào bạn")
        self.assertEqual(live.merge_transcript("Xin chào bạn", "chào bạn"), "Xin chào bạn")


class TurnStateTests(unittest.TestCase):
    def test_full_turn_emits_snapshots_audio_and_turn_end(self):
        state = live.TurnState()
        events = state.events({"serverContent": {"inputTranscription": {"text": "Xin chào"}}})
        self.assertEqual(events[-1], {"type": "transcript", "role": "user", "text": "Xin chào", "final": False, "turnId": "t1"})
        events = state.events({"serverContent": {"outputTranscription": {"text": "Hello"}, "modelTurn": {"parts": [
            {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAAA"}}]}}})
        self.assertIn({"type": "audio", "data": "AAAA"}, events)
        self.assertIn({"type": "transcript", "role": "assistant", "text": "Hello", "final": False, "turnId": "t1"}, events)
        events = state.events({"serverContent": {"generationComplete": True}})
        self.assertEqual(events, [{"type": "audio_end", "turnId": "t1"}])
        events = state.events({"serverContent": {"turnComplete": True}})
        self.assertIn({"type": "turn_end", "turnId": "t1"}, events)
        self.assertIn({"type": "transcript", "role": "user", "text": "Xin chào", "final": True, "turnId": "t1"}, events)
        next_events = state.events({"serverContent": {"inputTranscription": {"text": "Tiếp"}}})
        self.assertEqual(next_events[-1]["turnId"], "t2")

    def test_interrupt_clears_partial_assistant_reply(self):
        state = live.TurnState()
        state.events({"serverContent": {"outputTranscription": {"text": "Hel"}}})
        events = state.events({"serverContent": {"interrupted": True}})
        self.assertEqual(events[0]["type"], "interrupted")
        events = state.events({"serverContent": {"outputTranscription": {"text": "Xin lỗi"}}})
        self.assertEqual(events[-1]["text"], "Xin lỗi")

    def test_provider_error_payload_maps_to_friendly_error(self):
        with self.assertRaises(live.LiveError) as caught:
            live.TurnState().events({"error": {"code": 429, "message": "RESOURCE_EXHAUSTED"}})
        self.assertEqual(caught.exception.code, "LIVE_PROVIDER_QUOTA")
        with self.assertRaises(live.LiveError) as caught:
            live.TurnState().events({"error": {"code": 403, "message": "API key not valid"}})
        self.assertEqual(caught.exception.code, "LIVE_PROVIDER_AUTH")


class FakeClient:
    def __init__(self):
        self.inbox = queue.Queue()
        self.sent = []
        self.closed = False
        self.lock = threading.Lock()

    def push(self, payload):
        if isinstance(payload, dict):
            payload = json.dumps(payload)
        self.inbox.put((1, payload.encode("utf-8")))

    def recv(self):
        item = self.inbox.get()
        if item is None:
            raise WebSocketClosed(1000, "")
        return item

    def send_text(self, text):
        with self.lock:
            self.sent.append(json.loads(text))

    def close(self, code=1000, reason=""):
        self.closed = True
        self.inbox.put(None)

    def events(self, kind=None):
        with self.lock:
            items = list(self.sent)
        return [item for item in items if kind is None or item.get("type") == kind]


class FakeUpstream:
    def __init__(self):
        self.inbox = queue.Queue()
        self.sent = []
        self.closed = False
        self.lock = threading.Lock()

    def push(self, payload):
        self.inbox.put(json.dumps(payload) if isinstance(payload, dict) else payload)

    def send(self, text):
        with self.lock:
            self.sent.append(json.loads(text))

    def recv(self, timeout=None):
        try:
            item = self.inbox.get(timeout=timeout)
        except queue.Empty:
            raise TimeoutError from None
        if item is None:
            raise ConnectionError("closed")
        return item

    def close(self):
        self.closed = True
        self.inbox.put(None)

    def messages(self):
        with self.lock:
            return list(self.sent)


class RelayTests(unittest.TestCase):
    def setUp(self):
        self.config = live.parse_start({"type": "start", "mode": "interpret", "sourceLang": "vi-VN",
                                        "targetLang": "en-US", "voice": "Erinome", "history": []})
        self.client = FakeClient()
        self.upstream = FakeUpstream()
        self.usage = live.LiveUsage(10)
        ticket, budget = self.usage.start()
        self.result = {}
        self.thread = threading.Thread(target=lambda: self.result.setdefault("end", live.relay_session(
            self.client, self.upstream, self.config, budget_seconds=budget, usage_ticket=ticket, usage=self.usage)))
        self.thread.start()

    def tearDown(self):
        self.client.close()
        self.upstream.close()
        self.thread.join(timeout=3)

    def wait(self, predicate, timeout=2.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if predicate():
                return True
            time.sleep(0.01)
        return False

    def test_audio_update_and_finish_flow(self):
        pcm = b"\x02\x00" * 320
        self.client.push({"type": "audio", "data": base64.b64encode(pcm).decode(), "rate": 16000})
        self.assertTrue(self.wait(lambda: any("realtimeInput" in item and "audio" in item["realtimeInput"]
                                              for item in self.upstream.messages())))
        audio = next(item for item in self.upstream.messages() if "audio" in item.get("realtimeInput", {}))
        self.assertEqual(audio["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000")

        self.upstream.push({"serverContent": {"inputTranscription": {"text": "Xin chào"}}})
        self.upstream.push({"serverContent": {
            "outputTranscription": {"text": "Hello"},
            "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AQID"}}]}}})
        self.upstream.push({"serverContent": {"generationComplete": True, "turnComplete": True}})
        self.assertTrue(self.wait(lambda: self.client.events("turn_end")))
        self.assertTrue(self.client.events("audio"))
        self.assertTrue(self.client.events("transcript"))
        self.assertTrue(self.client.events("audio_end"))
        self.assertEqual(self.client.events("turn_end")[0]["turnId"], "t1")

        self.client.push({"type": "update", "targetLang": "ja-JP"})
        self.assertTrue(self.wait(lambda: any("ja-JP" in item.get("realtimeInput", {}).get("text", "")
                                              for item in self.upstream.messages())))
        self.assertEqual(self.client.events("config")[0]["targetLang"], "ja-JP")

        self.client.push({"type": "finish"})
        self.assertTrue(self.wait(lambda: self.result.get("end") == "finished"))
        self.assertTrue(self.wait(lambda: self.client.events("ended")))
        self.assertEqual(self.client.events("ended")[0]["reason"], "finished")
        self.assertTrue(self.upstream.closed)
        self.assertLessEqual(self.usage.remaining(), 600)

    def test_invalid_packet_reports_error_and_closes(self):
        self.client.push({"type": "audio", "data": "???", "rate": 16000})
        self.assertTrue(self.wait(lambda: self.client.events("error")))
        self.assertEqual(self.client.events("error")[0]["code"], "LIVE_BAD_REQUEST")

    def test_provider_goaway_asks_client_to_reconnect(self):
        self.upstream.push({"goAway": {"timeLeft": "5s"}})
        self.assertTrue(self.wait(lambda: self.result.get("end") == "provider_restart"))
        self.assertTrue(self.wait(lambda: any(item.get("reason") == "provider_restart" for item in self.client.events("ended"))))


class UsageTests(unittest.TestCase):
    def test_reserves_budget_limits_concurrency_and_refunds_unused(self):
        usage = live.LiveUsage(1, max_sessions=1)
        ticket, budget = usage.start()
        self.assertEqual(budget, 60)
        with self.assertRaises(live.LiveError) as busy:
            usage.start()
        self.assertEqual(busy.exception.code, "LIVE_BUSY")
        usage.finish(ticket, 12.5)
        self.assertEqual(usage.remaining(), int(60 - 12.5))
        ticket, budget = usage.start()
        usage.finish(ticket, 60)
        self.assertLess(usage.remaining(), 15)
        with self.assertRaises(live.LiveError) as quota:
            usage.start()
        self.assertEqual(quota.exception.code, "LIVE_QUOTA")


class FakeConnection(Exception):
    def __init__(self, status=200, message=None):
        self.status_code = status
        self.rcvd = None
        if message is not None:
            self.rcvd = type("Frame", (), {"code": message})()


class ConnectTests(unittest.TestCase):
    def test_tries_next_key_after_rejection_and_returns_ready_upstream(self):
        calls = []
        upstream = FakeUpstream()
        upstream.push({"setupComplete": {}})

        def connect(url, **kwargs):
            calls.append(kwargs["additional_headers"]["x-goog-api-key"])
            if len(calls) == 1:
                raise FakeConnection(429)
            return upstream

        setup = live.live_setup("gemini-3.8-live", live.parse_start({"type": "start", "mode": "interpret",
                                                                    "sourceLang": "vi-VN", "targetLang": "en-US"}))
        result = live.connect_upstream(["first", "second"], setup, connect=connect)
        self.assertIs(result, upstream)
        self.assertEqual(calls, ["first", "second"])
        self.assertEqual(upstream.messages()[0], setup)

    def test_configuration_rejection_surfaces_friendly_error_without_key(self):
        def connect(url, **kwargs):
            raise FakeConnection(400)

        setup = live.live_setup("gemini-bad", live.parse_start({"type": "start", "mode": "interpret",
                                                               "sourceLang": "vi-VN", "targetLang": "en-US"}))
        with self.assertRaises(live.LiveError) as caught:
            live.connect_upstream(["secret-value"], setup, connect=connect)
        self.assertEqual(caught.exception.code, "LIVE_PROVIDER_CONFIG")
        self.assertNotIn("secret-value", caught.exception.message)

    def test_setup_error_payload_maps_to_provider_error(self):
        upstream = FakeUpstream()
        upstream.push({"error": {"code": 429, "message": "RESOURCE_EXHAUSTED"}})
        with self.assertRaises(live.LiveError) as caught:
            live.connect_upstream(["only"], {}, connect=lambda *a, **k: upstream)
        self.assertEqual(caught.exception.code, "LIVE_PROVIDER_QUOTA")


class AuthorizeTests(unittest.TestCase):
    def values(self, **overrides):
        base = {"GEMINI_LIVE_ENABLED": "true", "DEMO_TOKEN": "demo"}
        base.update(overrides)
        return base

    def test_disabled_and_unauthorized(self):
        with self.assertRaises(live.LiveError) as caught:
            live.authorize(self.values(GEMINI_LIVE_ENABLED="false"), "demo")
        self.assertEqual(caught.exception.code, "LIVE_DISABLED")
        with self.assertRaises(live.LiveError) as caught:
            live.authorize(self.values(), "wrong")
        self.assertEqual(caught.exception.code, "LIVE_UNAUTHORIZED")
        live.authorize(self.values(), "demo")
        live.authorize(self.values(), "", trusted_loopback=True, loopback=True)


class LiveServerIntegrationTests(unittest.TestCase):
    """Dựng handler HTTP local thật + client WebSocket thật, chỉ giả lập upstream Gemini."""

    def setUp(self):
        import contextlib
        import io
        import tempfile
        from http.server import ThreadingHTTPServer
        from unittest.mock import patch
        from deployment.local.runtime import server

        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        data = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        env = data / ".env.local"
        env.write_text("DEMO_TOKEN=fixture-demo\nGEMINI_API_KEY=fixture-gemini\nGEMINI_LIVE_ENABLED=true\n")
        self.stack.enter_context(patch.object(server, "DATA", data))
        self.runtime = self.stack.enter_context(server.Runtime(server.settings(env)))
        self.upstream = FakeUpstream()
        self.connections = []

        def fake_connect(keys, setup, **kwargs):
            self.connections.append((keys, setup))
            self.upstream.push({"setupComplete": {}})
            return self.upstream

        # server.py nạp module này dưới tên riêng nên patch đúng đối tượng đang chạy.
        self.stack.enter_context(patch.object(server.live_relay, "connect_upstream", side_effect=fake_connect))
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), server.handler_class(self.runtime, trusted_loopback=True))
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.http.server_address[1]

    def tearDown(self):
        self.http.shutdown()
        self.http.server_close()
        self.upstream.close()

    def connect(self, query=""):
        from websockets.sync.client import connect
        return connect(f"ws://127.0.0.1:{self.port}/live{query}", open_timeout=3, close_timeout=1)

    def test_rejects_without_demo_token_when_not_trusted(self):
        from http.server import ThreadingHTTPServer
        from urllib.error import HTTPError
        from urllib.request import Request, urlopen
        http = ThreadingHTTPServer(("127.0.0.1", 0), server_handler_public(self.runtime))
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            request = Request(f"http://127.0.0.1:{http.server_address[1]}/live?token=wrong",
                              headers={"Upgrade": "websocket", "Connection": "Upgrade",
                                       "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13"})
            with self.assertRaises(HTTPError) as caught:
                urlopen(request, timeout=3)
            self.assertEqual(caught.exception.code, 401)
            self.assertEqual(json.loads(caught.exception.read())["error"]["code"], "LIVE_UNAUTHORIZED")
        finally:
            http.shutdown()
            http.server_close()

    def test_upgrades_relays_audio_and_closes_cleanly(self):
        with self.connect() as socket:
            start = {"type": "start", "mode": "interpret", "sourceLang": "vi-VN", "targetLang": "en-US",
                     "voice": "Erinome", "context": "Cuộc họp về HCMUTE"}
            socket.send(json.dumps(start))
            ready = json.loads(socket.recv(timeout=3))
            self.assertEqual(ready["type"], "ready")
            self.assertEqual(ready["targetLang"], "en-US")
            self.assertEqual(self.connections[0][1]["setup"]["model"], "models/gemini-3.8-live")
            self.assertIn("HCMUTE", self.connections[0][1]["setup"]["inputAudioTranscription"]["customVocabulary"])

            pcm = base64.b64encode(b"\x01\x00" * 320).decode()
            socket.send(json.dumps({"type": "audio", "data": pcm, "rate": 16000}))
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline and not any("audio" in item.get("realtimeInput", {}) for item in self.upstream.messages()):
                time.sleep(0.01)
            self.assertTrue(any("audio" in item.get("realtimeInput", {}) for item in self.upstream.messages()))

            self.upstream.push({"serverContent": {"inputTranscription": {"text": "Xin chào"}, "outputTranscription": {"text": "Hello"},
                                                 "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AQID"}}]},
                                                 "turnComplete": True}})
            received = []
            while not any(item.get("type") == "turn_end" for item in received):
                received.append(json.loads(socket.recv(timeout=3)))
            kinds = [item.get("type") for item in received]
            self.assertIn("audio", kinds)
            self.assertIn("transcript", kinds)
            self.assertIn("turn_end", kinds)

            socket.send(json.dumps({"type": "finish"}))
            while True:
                item = json.loads(socket.recv(timeout=3))
                if item.get("type") == "ended":
                    self.assertEqual(item["reason"], "finished")
                    break
        self.assertTrue(self.upstream.closed)


    def test_assistant_creates_one_scoped_job_and_returns_playable_result(self):
        calls = []
        job_id = "live-test-job"

        def response(status, payload):
            return {"statusCode": status, "body": json.dumps(payload), "headers": {}}

        gemini_enabled = False

        def voices(event, _context):
            self.assertEqual(event["requestContext"]["scope"], "demo")
            return response(200, {"languages": [{"lang": "en-US", "provider": "azure", "voices": [
                {"id": "MaleTest", "gender": "M", "styles": ["sad"]},
                {"id": "FemaleTest", "name": "Female Test", "gender": "F", "styles": ["cheerful", "sad"]},
            ]}], "providers": [{"id": "gemini", "enabled": gemini_enabled, "languages": [
                {"lang": "en-US", "provider": "gemini", "voices": [
                    {"id": "Charon", "gender": "N", "styles": ["cheerful"]},
                    {"id": "Kore", "gender": "N", "styles": ["cheerful"]},
                ]},
            ]}]})

        def submit(event, _context):
            self.assertEqual(event["requestContext"]["scope"], "demo")
            calls.append(json.loads(event["body"]))
            return response(202, {"jobId": job_id, "status": "PENDING"})

        def job(event, _context):
            self.assertEqual(event["pathParameters"]["id"], job_id)
            return response(200, {"status": "DONE", "audioUrl": "http://127.0.0.1:8000/media/test"})

        self.runtime.handlers.update({
            self.runtime.router.VOICES_FUNCTION_NAME: voices,
            self.runtime.router.SUBMIT_FUNCTION_NAME: submit,
            self.runtime.router.HISTORY_FUNCTION_NAME: job,
        })
        with self.connect() as socket:
            socket.send(json.dumps({"type": "start", "mode": "assistant", "lang": "vi-VN"}))
            self.assertEqual(json.loads(socket.recv(timeout=3))["lang"], "vi-VN")
            args = {"text": "Welcome home.", "lang": "en-US"}
            self.upstream.push({"toolCall": {"functionCalls": [
                {"id": "call-1", "name": "create_speech", "args": args},
            ]}})
            deadline = time.monotonic() + 3
            while not self.upstream.messages() and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertEqual(calls, [])
            error = self.upstream.messages()[0]["toolResponse"]["functionResponses"][0]["response"]
            self.assertEqual(error["code"], "VOICE_REQUIRED")

            request = {**args, "gender": "female", "style": "cheerful"}
            self.upstream.push({"toolCall": {"functionCalls": [
                {"id": "off", "name": "create_speech", "args": request},
            ]}})
            deadline = time.monotonic() + 3
            while len(self.upstream.messages()) < 2 and time.monotonic() < deadline:
                time.sleep(0.01)
            error = self.upstream.messages()[1]["toolResponse"]["functionResponses"][0]["response"]
            self.assertEqual(error["code"], "GEMINI_TTS_UNAVAILABLE")
            self.assertEqual(calls, [])

            gemini_enabled = True
            call = {"id": "call-2", "name": "create_speech", "args": request}
            self.upstream.push({"toolCall": {"functionCalls": [call, call]}})
            queued = json.loads(socket.recv(timeout=3))
            done = json.loads(socket.recv(timeout=3))
            self.assertEqual((queued["type"], queued["status"], queued["voiceName"]), ("speech", "accepted", "Kore"))
            self.assertEqual((done["status"], done["jobId"], done["audioUrl"]),
                             ("DONE", job_id, "http://127.0.0.1:8000/media/test"))
            self.assertEqual(len(calls), 1)
            self.assertEqual((calls[0]["text"], calls[0]["lang"], calls[0]["voice"], calls[0]["style"]),
                             ("Welcome home.", "en-US", "Kore", "cheerful"))
            self.assertEqual(calls[0]["provider"], "gemini")
            socket.send(json.dumps({"type": "finish"}))


def server_handler_public(runtime):
    from deployment.local.runtime import server
    return server.handler_class(runtime, trusted_loopback=False)


class SharedContractTests(unittest.TestCase):
    """Danh sách ngôn ngữ/giọng của Python khớp frontend/shared/live.ts để UI không gửi giá trị bị từ chối."""

    def test_languages_and_voices_match_shared_module(self):
        source = (ROOT / "frontend/shared/live.ts").read_text()
        block = source[source.index("LIVE_LANGUAGE_CODES = ["):source.index("] as const;")]
        codes = [item.strip().strip('"') for item in block.split("[", 1)[1].split(",") if item.strip()]
        self.assertEqual(codes, list(live.LIVE_LANGUAGES))
        voices = source[source.index("LIVE_VOICES: {"):source.index("export type LiveMode")]
        ids = [line.split('"')[1] for line in voices.splitlines() if line.strip().startswith("{ id:")]
        self.assertEqual(ids, list(live.LIVE_VOICES))


if __name__ == "__main__":
    unittest.main()
