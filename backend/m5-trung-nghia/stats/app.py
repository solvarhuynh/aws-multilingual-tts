"""Bounded statistics over both job stores for the backend demo scope."""

import os

from tts_common import config, db
from tts_common.errors import error_response, json_response, log_json
from tts_common.utils import get_user_id


def _scan_limit():
    try:
        value = int(os.environ.get("STATS_SCAN_MAX_JOBS", "200"))
    except ValueError:
        return 0
    return value if 1 <= value <= 5000 else 0


def _collect(event, limit):
    scope = get_user_id(event)
    result = {"totalJobs": 0, "totalChars": 0, "byLang": {}, "cacheHits": 0}
    for job_id in db.list_job_ids(scope, limit, min(20, limit + 1)):
        job = db.get_job(scope, job_id)
        if job is None:
            continue
        if job.get("userId") != scope or job.get("jobId") != job_id:
            raise ValueError("Job metadata does not match its key")
        chars, lang = job.get("charCount"), job.get("lang")
        if type(chars) is not int or chars < 0 or not isinstance(lang, str):
            raise ValueError("Invalid job metadata")
        result["totalJobs"] += 1
        result["totalChars"] += chars
        result["byLang"][lang] = result["byLang"].get(lang, 0) + 1
    return result


def handler(event, context):
    """Return exact visible-job totals, or 503 if a bounded scan cannot finish."""
    try:
        limit = _scan_limit()
        if not limit or not config.JOBS_BUCKET:
            raise ValueError("Stats not configured")
        return json_response(200, _collect(event or {}, limit))
    except Exception as error:
        log_json(module="M5", operation="stats", status="UNAVAILABLE", errorCode=type(error).__name__)
        return error_response(503, "STATS_UNAVAILABLE", "Chưa thể tính đầy đủ thống kê. Vui lòng thử lại sau.")
