"""Tạo giọng đọc thật từ lệnh của Trợ lý TTS trong phiên Live local.

Dùng đúng router local (GET /voices, POST /synthesize, GET /jobs/{id}) để chọn giọng từ catalog
thật rồi tạo job qua worker hiện có; không gọi nhà cung cấp nào trực tiếp ở đây.
"""

import math
import re
import unicodedata
import uuid

try:
    from deployment.local.runtime.live import LIVE_LANGUAGES
except ImportError:  # chạy trực tiếp server.py không qua package
    from live import LIVE_LANGUAGES

# Google Cloud Gemini-TTS prebuilt voice metadata. The shared catalog may still say "N".
# https://docs.cloud.google.com/text-to-speech/docs/gemini-tts#voice_options
GEMINI_VOICE_GENDERS = {
    **dict.fromkeys(("Achernar", "Aoede", "Autonoe", "Callirrhoe", "Despina", "Erinome", "Gacrux",
                     "Kore", "Laomedeia", "Leda", "Pulcherrima", "Sulafat", "Vindemiatrix", "Zephyr"), "F"),
    **dict.fromkeys(("Achird", "Algenib", "Algieba", "Alnilam", "Charon", "Enceladus", "Fenrir", "Iapetus",
                     "Orus", "Puck", "Rasalgethi", "Sadachbia", "Sadaltager", "Schedar", "Umbriel",
                     "Zubenelgenubi"), "M"),
}

STYLE_ALIASES = {
    "neutral": "neutral", "trung tinh": "neutral", "binh thuong": "neutral", "tu nhien": "neutral",
    "mac dinh": "neutral", "binh diu": "neutral",
    "cheerful": "cheerful", "vui": "cheerful", "vui ve": "cheerful", "vui tuoi": "cheerful", "phuc loi": "cheerful",
    "sad": "sad", "buon": "sad", "buon ba": "sad", "sau lang": "sad", "trong buoc": "sad",
    "serious": "serious", "trang trong": "serious", "nghiem tuc": "serious", "chinh te": "serious",
    "friendly": "friendly", "than thien": "friendly", "than mat": "friendly", "gan gui": "friendly",
    "excited": "excited", "hao hung": "excited", "phan khich": "excited", "sung": "excited",
    "calm": "calm", "diem tinh": "calm", "truyen cam": "calm", "binh tinh": "calm",
    "gentle": "gentle", "nhe nhang": "gentle", "diu dang": "gentle", "mem mai": "gentle",
    "empathetic": "empathetic", "dong cam": "empathetic", "thau hieu": "empathetic",
    "whispering": "whispering", "thi tham": "whispering", "thi thao": "whispering",
    "narration": "narration", "ke chuyen": "narration", "tu su": "narration", "doc truyen": "narration",
    "confident": "confident", "tu tin": "confident", "manh me": "confident",
    "hopeful": "hopeful", "hy vong": "hopeful", "lac quan": "hopeful",
    "reassuring": "reassuring", "tran an": "reassuring", "truyen y": "reassuring",
    "angry": "angry", "tuc gian": "angry", "gian": "angry", "giang": "angry",
    "surprised": "surprised", "ngac nhien": "surprised", "bat ngo": "surprised",
    "curious": "curious", "to mo": "curious", "to long": "curious",
    "anxious": "anxious", "lo lang": "anxious", "cang thang": "anxious",
    "mysterious": "mysterious", "bi an": "mysterious", "huyen bi": "mysterious",
    "urgent": "urgent", "khan cap": "urgent", "gap": "urgent",
    "sarcastic": "sarcastic", "cham biem": "sarcastic", "che bai": "sarcastic",
    "fearful": "fearful", "so hai": "fearful", "so": "fearful",
    "unfriendly": "unfriendly", "lao long": "unfriendly",
    "shouting": "shouting", "ho het": "shouting",
    "newscast": "newscast", "doc ban tin": "newscast",
    "chat": "chat", "tro chuyen": "chat",
    "customerservice": "customerservice", "cham soc khach hang": "customerservice",
    "assistant": "assistant", "tro ly": "assistant",
}

STYLE_LABELS = {
    "neutral": "trung tính", "cheerful": "vui vẻ", "sad": "buồn", "serious": "trang trọng",
    "friendly": "thân thiện", "excited": "hào hứng", "calm": "điềm tĩnh", "gentle": "nhẹ nhàng",
    "empathetic": "đồng cảm", "whispering": "thì thầm", "narration": "kể chuyện",
    "confident": "tự tin", "hopeful": "hy vọng", "reassuring": "trấn an", "angry": "tức giận",
    "surprised": "ngạc nhiên", "curious": "tò mò", "anxious": "lo lắng", "mysterious": "bí ẩn",
    "urgent": "khẩn cấp", "sarcastic": "châm biếm", "fearful": "sợ hãi",
}

LANG_ALIASES = {
    "vi": "vi-VN", "vietnamese": "vi-VN", "vn": "vi-VN",
    "en": "en-US", "english": "en-US", "eng": "en-US", "us": "en-US",
    "ja": "ja-JP", "japanese": "ja-JP", "jp": "ja-JP",
    "ko": "ko-KR", "korean": "ko-KR", "kr": "ko-KR",
    "zh": "cmn-CN", "zh-cn": "cmn-CN", "cmn": "cmn-CN",
    "chinese": "cmn-CN", "mandarin": "cmn-CN", "trung": "cmn-CN", "tieng trung": "cmn-CN",
    "fr": "fr-FR", "french": "fr-FR",
    "de": "de-DE", "german": "de-DE",
    "es": "es-ES", "spanish": "es-ES",
    "pt": "pt-BR", "portuguese": "pt-BR",
    "it": "it-IT", "italian": "it-IT",
    "ru": "ru-RU", "russian": "ru-RU",
    "th": "th-TH", "thai": "th-TH",
    "id": "id-ID", "indonesian": "id-ID",
    "ms": "ms-MY", "malay": "ms-MY",
    "hi": "hi-IN", "hindi": "hi-IN",
    "ar": "ar-SA", "arabic": "ar-SA",
    "tr": "tr-TR", "turkish": "tr-TR",
    "nl": "nl-NL", "dutch": "nl-NL",
    "pl": "pl-PL", "polish": "pl-PL",
    "uk": "uk-UA", "ukrainian": "uk-UA",
    "sv": "sv-SE", "swedish": "sv-SE",
    "fil": "fil-PH", "tagalog": "fil-PH", "philippines": "fil-PH",
}


def _plain(text):
    """Bỏ dấu tiếng Việt để so khớp tên ngôn ngữ/giọng/sắc thái người dùng nói."""
    normalized = unicodedata.normalize("NFD", str(text or "").replace("đ", "d").replace("Đ", "D"))
    return "".join(char for char in normalized if unicodedata.category(char) != "Mn").casefold().strip()


# Tên hiển thị tiếng Việt/Anh của LIVE_LANGUAGES cũng được chấp nhận làm alias.
_LANG_NAME_ALIASES = {}
for _code, (_vi_name, _en_name) in LIVE_LANGUAGES.items():
    _LANG_NAME_ALIASES[_plain(_vi_name)] = _code
    _LANG_NAME_ALIASES[_plain(_en_name)] = _code
_LANG_NAME_ALIASES.update(LANG_ALIASES)


def _clean(text):
    if not isinstance(text, str):
        return ""
    value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
    return re.sub(r"[ \t]+", " ", value).strip()


def _load_catalog(runtime):
    """Lấy đúng danh mục mà web/app thấy từ GET /voices, gồm các provider đang bật."""
    try:
        status, payload = runtime.call_api("GET", "/voices")
    except Exception:  # noqa: BLE001 - lỗi danh mục trả về thông báo cho trợ lý
        return None
    if status != 200 or not isinstance(payload, dict):
        return None
    catalog, seen = [], set()

    def add(items):
        for item in items or []:
            if not isinstance(item, dict):
                continue
            lang, provider, voices = item.get("lang"), item.get("provider"), item.get("voices")
            if not isinstance(lang, str) or not isinstance(provider, str) or not isinstance(voices, list):
                continue
            if (provider, lang) in seen or provider != "gemini":
                continue
            seen.add((provider, lang))
            catalog.append({"lang": lang, "provider": provider, "engine": item.get("engine"), "voices": voices})

    add(payload.get("languages"))
    for group in payload.get("providers") or []:
        if isinstance(group, dict) and group.get("enabled") is True:
            add(group.get("languages"))
    return catalog


def _resolve_language(catalog, raw):
    text = str(raw or "").strip()
    if not text:
        return None, []
    by_code = {}
    for entry in catalog:
        by_code.setdefault(entry["lang"], []).append(entry)
    for code in by_code:
        if code.casefold() == text.casefold():
            return code, by_code[code]
    plain = _plain(text)
    alias = _LANG_NAME_ALIASES.get(plain)
    if alias and alias in by_code:
        return alias, by_code[alias]
    if alias:
        text = alias
    elif "-" in text:
        return None, []
    base = _plain(text).split("-")[0]
    matches = sorted(code for code in by_code if _plain(code).split("-")[0] == base)
    if matches:
        preferred = _LANG_NAME_ALIASES.get(base)
        code = preferred if preferred in matches else matches[0]
        return code, by_code[code]
    return None, []


def _gender_code(value):
    plain = _plain(value)
    if plain in {"male", "m", "nam", "man", "boy", "giong nam"}:
        return "M"
    if plain in {"female", "f", "nu", "girl", "woman", "giong nu"}:
        return "F"
    return None


def _style_id(value, available_styles):
    raw = str(value or "").strip()
    if not raw:
        return "neutral", None
    plain = _plain(raw)
    if plain in {"neutral", "trung tinh", "binh thuong", "tu nhien", "mac dinh", "binh diu"}:
        return "neutral", None
    lookup = {style.casefold(): style for style in available_styles}
    if raw.casefold() in lookup:
        return lookup[raw.casefold()], None
    if plain in lookup:
        return lookup[plain], None
    alias = STYLE_ALIASES.get(plain)
    if alias:
        return alias, None
    return None, raw


def _voice_styles(voice):
    styles = voice.get("styles")
    return [item for item in styles if isinstance(item, str)] if isinstance(styles, list) else []


def _voice_gender(voice):
    gender = str(voice.get("gender") or "").upper()
    if gender in {"F", "FEMALE"}:
        return "F"
    if gender in {"M", "MALE"}:
        return "M"
    return GEMINI_VOICE_GENDERS.get(voice.get("id"), "")


def _pick_voice(entries, lang, gender, style, hint):
    voices = [(entry, voice) for entry in entries for voice in entry.get("voices") or []
              if isinstance(voice, dict) and isinstance(voice.get("id"), str)]
    if not voices:
        return None, ("LANG_NOT_SUPPORTED", f"Ngôn ngữ {lang} chưa có giọng đọc nào.")
    names = ", ".join(sorted({str(v.get("name") or v["id"]) for _, v in voices}))
    if isinstance(hint, str) and hint.strip():
        key = _plain(hint)
        matched = [(e, v) for e, v in voices
                   if key and (key in _plain(v["id"]) or key == _plain(v.get("name") or ""))]
        if not matched:
            return None, ("VOICE_NOT_FOUND", f"Ngôn ngữ {lang} không có giọng tên '{hint}'. Hiện có: {names}.")
        entry, voice = matched[0]
        if gender and _voice_gender(voice) != gender:
            return None, ("VOICE_GENDER_MISMATCH", "Tên giọng và lựa chọn nam hoặc nữ không khớp. Hỏi lại người dùng.")
        if style != "neutral" and style not in _voice_styles(voice):
            label = voice.get("name") or voice["id"]
            return None, ("STYLE_UNSUPPORTED", f"Giọng {label} chưa hỗ trợ sắc thái '{style}'. Hãy đọc giọng trung tính hoặc chọn giọng khác.")
        return (entry, voice), None

    def matches(voice):
        if gender and _voice_gender(voice) != gender:
            return False
        return style == "neutral" or style in _voice_styles(voice)

    candidates = [(e, v) for e, v in voices if matches(v)]
    if not candidates:
        gender_label = {"M": "giọng nam", "F": "giọng nữ"}.get(gender or "", "")
        if style != "neutral":
            scope = f"{gender_label} " if gender_label else ""
            return None, ("STYLE_UNSUPPORTED",
                          f"Ngôn ngữ {lang} hiện chưa có {scope}giọng hỗ trợ sắc thái '{style}'. "
                          "Có thể đọc giọng trung tính hoặc đổi giọng/ngôn ngữ khác.")
        return None, ("VOICE_NOT_FOUND", f"Ngôn ngữ {lang} không có {gender_label or 'giọng phù hợp'}. Hiện có: {names}.")
    return candidates[0], None


def _speed(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return 1.0
    return round(max(0.7, min(1.2, float(value))), 2)


def create_speech(runtime, args):
    """Trả (phản hồi công cụ cho Gemini, thẻ giọng gửi client hoặc None khi lỗi)."""
    def fail(code, message):
        return {"status": "error", "code": code, "message": message}, None

    if not isinstance(args, dict):
        return fail("INVALID_INPUT", "Yêu cầu tạo giọng không hợp lệ.")
    text = _clean(args.get("text"))
    if not text:
        return fail("TEXT_REQUIRED", "Chưa có nội dung cần đọc. Hãy hỏi người dùng đoạn văn bản cần đọc.")
    if not _clean(args.get("lang")):
        return fail("LANG_REQUIRED", "Hỏi người dùng muốn nghe bản thu bằng ngôn ngữ nào.")
    gender = _gender_code(args.get("gender"))
    if not (gender or args.get("gender") == "any" or _clean(args.get("voice"))):
        return fail("VOICE_REQUIRED", "Hỏi người dùng muốn giọng nam hay giọng nữ.")
    if not _clean(args.get("style")):
        return fail("STYLE_REQUIRED", "Hỏi người dùng muốn sắc thái nào.")
    limit = int(runtime.values.get("MAX_CHARS", 10000))
    if len(text) > limit:
        return fail("TEXT_TOO_LONG", f"Đoạn cần đọc vượt quá {limit} ký tự. Hãy đề nghị người dùng chia nhỏ đoạn rồi tạo từng phần.")
    catalog = _load_catalog(runtime)
    if catalog is None:
        return fail("VOICES_UNAVAILABLE", "Danh sách giọng đọc chưa sẵn sàng. Bạn thử lại sau nhé.")
    if not catalog:
        return fail("GEMINI_TTS_UNAVAILABLE", "Gemini TTS chưa được bật trên máy chủ. Hãy báo người dùng kiểm tra cấu hình Gemini TTS.")
    lang, entries = _resolve_language(catalog, args.get("lang"))
    if not entries:
        supported = ", ".join(sorted({entry["lang"] for entry in catalog}))
        raw = str(args.get("lang") or "").strip() or "(chưa nêu)"
        return fail("LANG_NOT_SUPPORTED",
                    f"Ứng dụng chưa có giọng đọc cho ngôn ngữ {raw}. Các mã ngôn ngữ đang có giọng: {supported}.")
    available_styles = sorted({style for entry in entries for voice in entry.get("voices") or []
                               if isinstance(voice, dict) for style in _voice_styles(voice)})
    style, unknown = _style_id(args.get("style"), available_styles)
    if unknown is not None:
        options = ", ".join(available_styles) or "neutral"
        return fail("STYLE_UNSUPPORTED", f"Sắc thái '{unknown}' chưa được hỗ trợ. Các sắc thái dùng được: {options}.")
    picked, problem = _pick_voice(entries, lang, gender, style, args.get("voice"))
    if problem:
        return fail(*problem)
    entry, voice = picked
    speed = _speed(args.get("speed"))
    body = {
        "text": text, "lang": lang, "voice": voice["id"], "speed": speed,
        "provider": entry["provider"], "style": style, "styleIntensity": 1.0, "translateTo": None,
    }
    try:
        status, payload = runtime.call_api(
            "POST", "/synthesize", body=body,
            headers={"Idempotency-Key": "live-" + uuid.uuid4().hex, "Content-Type": "application/json"})
    except Exception:  # noqa: BLE001
        return fail("SPEECH_FAILED", "Chưa gửi được yêu cầu tạo giọng. Bạn thử lại sau nhé.")
    if status not in (200, 202) or not isinstance(payload, dict) or not isinstance(payload.get("jobId"), str):
        message = ""
        if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
            message = str(payload["error"].get("message") or "")
        return fail("SPEECH_REJECTED", message or "Ứng dụng chưa nhận được yêu cầu tạo giọng.")
    job_id = payload["jobId"]
    voice_name = str(voice.get("name") or voice["id"])
    voice_gender = _voice_gender(voice)
    gender_label = "giọng nữ" if voice_gender == "F" else "giọng nam" if voice_gender == "M" else "giọng đọc"
    lang_name = LIVE_LANGUAGES.get(lang, (lang, ""))[0]
    style_label = STYLE_LABELS.get(style, style)
    card = {
        "jobId": job_id, "text": text, "lang": lang, "voice": voice["id"], "voiceName": voice_name,
        "provider": "gemini", "style": style, "speed": speed,
    }
    tool = {
        "status": "accepted", "jobId": job_id, "lang": lang, "langName": lang_name,
        "voice": voice_name, "gender": gender_label, "style": style, "provider": entry["provider"],
        "message": (f"Đã bắt đầu tạo bản đọc bằng {voice_name} ({gender_label}), ngôn ngữ {lang_name}, "
                    f"sắc thái {style_label}, tốc độ {speed}. Bản nghe sẽ hiện trên màn hình khi xong; "
                    "chỉ báo ngắn gọn, không đọc lại đoạn văn."),
    }
    return tool, card


def job_result(runtime, job_id):
    """Trạng thái cuối của job tạo giọng; None khi còn đang xử lý hoặc chưa đọc được."""
    if not isinstance(job_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", job_id):
        return None
    try:
        status, payload = runtime.call_api("GET", f"/jobs/{job_id}")
    except Exception:  # noqa: BLE001
        return None
    if status != 200 or not isinstance(payload, dict):
        return None
    state = payload.get("status")
    if state == "DONE" and payload.get("audioUrl"):
        return {"status": "DONE", "audioUrl": payload.get("audioUrl"), "resolvedStyle": payload.get("resolvedStyle")}
    if state == "FAILED":
        error = payload.get("error")
        message = error.get("message") if isinstance(error, dict) else (error if isinstance(error, str) else "")
        return {"status": "FAILED", "message": message or "Chưa tạo được giọng đọc."}
    return None
