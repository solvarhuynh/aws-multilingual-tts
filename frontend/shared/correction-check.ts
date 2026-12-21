// Budget for Gemini plus the Sydney API, SSM and quota round-trips.
export const CORRECTION_WAIT_MS = 20_000;

/** Bỏ chờ một kết quả AI; phản hồi muộn không được dùng để tạo job. */
export function skippableCorrection<T>(call: (signal: AbortSignal) => Promise<T>, waitMs = CORRECTION_WAIT_MS) {
  const controller = new AbortController();
  let resolveSkip!: (value: null) => void;
  const skipped = new Promise<null>(resolve => { resolveSkip = resolve; });
  const cancel = () => { resolveSkip(null); controller.abort(); };
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; cancel(); }, waitMs);
  return {
    result: Promise.race([(async () => call(controller.signal))(), skipped])
      .finally(() => clearTimeout(timeout)),
    get timedOut() { return timedOut; },
    skip: cancel,
    abort: cancel,
  };
}

export function correctionNotice(reason?: string) {
  if (reason === 'GEMINI_QUOTA' || reason === 'GEMINI_DAILY_LIMIT')
    return 'Hết lượt kiểm tra chính tả. Dùng nguyên văn.';
  if (reason === 'GEMINI_TIMEOUT')
    return 'Kiểm tra chính tả quá hạn. Dùng nguyên văn.';
  return 'Chưa kiểm tra được chính tả. Dùng nguyên văn.';
}
