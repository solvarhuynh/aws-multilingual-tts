"""Khung WebSocket RFC 6455 tối thiểu cho relay /live của runtime local.

Chỉ phục vụ kết nối localhost/LAN của bộ dev; không dùng cho AWS deploy.
"""

import base64
import hashlib
import struct
import threading

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_MESSAGE = 64 * 1024


class WebSocketError(Exception):
    pass


class WebSocketClosed(WebSocketError):
    def __init__(self, code=1000, reason=""):
        super().__init__(reason or f"WebSocket đóng ({code}).")
        self.code = code
        self.reason = reason


class WebSocket:
    def __init__(self, rfile, wfile):
        self.rfile = rfile
        self.wfile = wfile
        self._send_lock = threading.Lock()
        self.closed = False

    @classmethod
    def accept(cls, handler):
        key = handler.headers.get("Sec-WebSocket-Key", "").strip()
        upgrade = handler.headers.get("Upgrade", "").lower()
        version = handler.headers.get("Sec-WebSocket-Version", "").strip()
        if "websocket" not in upgrade or not key or len(key) > 200 or version != "13":
            raise WebSocketError("Yêu cầu nâng cấp WebSocket không hợp lệ.")
        accept = base64.b64encode(hashlib.sha1((key + GUID).encode("ascii")).digest()).decode("ascii")
        # Ghi thẳng HTTP/1.1 để không đổi protocol_version của các API HTTP thường.
        handler.wfile.write((
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        ).encode("ascii"))
        handler.wfile.flush()
        handler.close_connection = True
        return cls(handler.rfile, handler.wfile)

    def _read_exact(self, size):
        data = self.rfile.read(size)
        if data is None or len(data) != size:
            raise WebSocketClosed(1006, "Kết nối bị ngắt.")
        return data

    @staticmethod
    def _unmask(payload, mask):
        if not payload:
            return b""
        return bytes(byte ^ mask[index & 3] for index, byte in enumerate(payload))

    def recv(self):
        """Đọc một message hoàn chỉnh; trả (opcode, payload). Tự trả lời ping."""
        fragments = bytearray()
        opcode = None
        while True:
            first, second = self._read_exact(2)
            fin = bool(first & 0x80)
            if first & 0x70:
                raise WebSocketError("Frame WebSocket có bit dự phòng không hợp lệ.")
            frame_opcode = first & 0x0F
            if not second & 0x80:
                # RFC 6455: frame từ client bắt buộc phải được che.
                raise WebSocketError("Frame client phải được che.")
            length = second & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            if length > MAX_MESSAGE:
                raise WebSocketError("Gói WebSocket quá lớn.")
            mask = self._read_exact(4)
            payload = self._unmask(self._read_exact(length), mask)
            if frame_opcode == 8:
                code, reason = 1000, ""
                if len(payload) >= 2:
                    code = struct.unpack("!H", payload[:2])[0]
                    reason = payload[2:].decode("utf-8", "replace")[:120]
                raise WebSocketClosed(code, reason)
            if frame_opcode == 9:
                self._send(10, payload)
                continue
            if frame_opcode == 10:
                continue
            if frame_opcode in (1, 2):
                if opcode is not None:
                    raise WebSocketError("Frame nối tiếp không hợp lệ.")
                opcode, fragments = frame_opcode, bytearray(payload)
            elif frame_opcode == 0:
                if opcode is None:
                    raise WebSocketError("Frame nối tiếp không hợp lệ.")
                fragments.extend(payload)
            else:
                raise WebSocketError("Opcode WebSocket không được hỗ trợ.")
            if len(fragments) > MAX_MESSAGE:
                raise WebSocketError("Gói WebSocket quá lớn.")
            if fin:
                return opcode, bytes(fragments)

    def _send(self, opcode, payload=b""):
        length = len(payload)
        if length < 126:
            header = bytes([0x80 | opcode, length])
        elif length <= 0xFFFF:
            header = bytes([0x80 | opcode, 126]) + struct.pack("!H", length)
        else:
            header = bytes([0x80 | opcode, 127]) + struct.pack("!Q", length)
        with self._send_lock:
            if self.closed:
                raise WebSocketClosed(1001, "Kết nối đã đóng.")
            try:
                self.wfile.write(header + payload)
                self.wfile.flush()
            except OSError as error:
                self.closed = True
                raise WebSocketClosed(1006, "Không ghi được WebSocket.") from error

    def send_text(self, text):
        self._send(1, text.encode("utf-8"))

    def close(self, code=1000, reason=""):
        with self._send_lock:
            if self.closed:
                return
            self.closed = True
        try:
            payload = struct.pack("!H", code) + reason.encode("utf-8")[:120]
            length = len(payload)
            header = bytes([0x88, length]) if length < 126 else bytes([0x88, 126]) + struct.pack("!H", length)
            self.wfile.write(header + payload)
            self.wfile.flush()
        except OSError:
            pass
