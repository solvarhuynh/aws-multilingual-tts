"""Đọc cấu hình chung từ biến môi trường Lambda."""

import os


ENV = os.environ.get("ENV", "dev")
AUDIO_BUCKET = os.environ.get("AUDIO_BUCKET")
JOBS_BUCKET = os.environ.get("JOBS_BUCKET")
JOBS_PREFIX = os.environ.get("JOBS_PREFIX", "jobs/")
JOBS_TABLE = os.environ.get("JOBS_TABLE")
SYNTH_FUNCTION_NAME = os.environ.get("SYNTH_FUNCTION_NAME")
PRESIGN_TTL_SECONDS = int(os.environ.get("PRESIGN_TTL_SECONDS", "3600"))
CHUNK_SIZE = int(os.environ.get("CHUNK_SIZE", "1500"))
MAX_CHARS = int(os.environ.get("MAX_CHARS", "10000"))
DEFAULT_SPEED = float(os.environ.get("DEFAULT_SPEED", "0.9"))
# Recovery phải đối soát kết quả thực; tuổi job không chứng minh provider đã thất bại.
STALE_JOB_SECONDS = int(os.environ.get("STALE_JOB_SECONDS", "1800"))

DAILY_CHAR_LIMIT = int(os.environ.get("DAILY_CHAR_LIMIT", "30000"))
JOB_TTL_DAYS = int(os.environ.get("JOB_TTL_DAYS", "30"))
