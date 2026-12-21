import type { StoryPlan, StoryProgress } from '../../../shared/story';
import { expressionName } from '../../../shared/expression';
import { languageNames } from '../../../shared/languages';
import { providerName } from '../../../shared/voices';
import { Icon } from './ui';
import { useEffect, useState } from 'react';
import Select from './Select';
import { storyItemError as itemError } from '../../../shared/story-errors';

export function confirmedProgress(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

const statusName: Record<string, string> = { DRAFT: 'Chưa chạy', RUNNING: 'Đang chạy', DONE: 'Đã hoàn tất',
  FAILED: 'Có lỗi', UNCERTAIN: 'Cần đối soát', BLOCKED_QUOTA: 'Đã chạm giới hạn', STALE: 'Nội dung đã đổi',
  COMPLETED: 'Đã hoàn tất', PAUSING: 'Đang dừng cấp đoạn mới', PAUSED: 'Đã tạm dừng',
  NEEDS_ATTENTION: 'Cần kiểm tra', QUEUED: 'Đang chờ', SUBMITTING: 'Đang gửi',
  SUBMITTED: 'Đã gửi', PROCESSING: 'Đang xử lý' };
const recoveryName: Record<string, string> = {
  PLAN_STALE: 'Chương đã thay đổi. Hãy tạo kế hoạch audio mới.',
  WORKER_EVENT_FAILED: 'Kết quả worker chưa xác định. Hệ thống không tự gửi lại để tránh tạo job hoặc tính phí trùng.',
  WORKER_REDRIVE_UNCERTAIN: 'Chưa xác nhận được lượt worker. Cần kiểm tra trước khi tiếp tục.',
  HEADLESS_DISABLED: 'Điều phối tự động đang tắt. Có thể bật STORY_HEADLESS_ENABLED sau khi xác minh quyền Sandbox.',
};
const planDate = (value: string) => new Intl.DateTimeFormat('vi-VN',
  { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
const emotionError: Record<string, string> = {
  EMOTION_UNAVAILABLE: 'Chưa nhận diện được cảm xúc bằng Gemini.',
  EMOTION_NOT_CONFIGURED: 'Máy chủ chưa bật nhận diện cảm xúc.',
  EMOTION_QUOTA: 'Đã hết lượt nhận diện cảm xúc hôm nay.',
};

export default function StoryRunProgress({ plan, progress, plans, voiceLabel, busy, hasCursor,
  onSelectPlan, onNext, onTop, currentId, playing, onPlay, onPause, onResume, onRetry, onRetryNaturally }: {
  plan: StoryPlan; progress: StoryProgress; plans: StoryPlan[]; voiceLabel: string;
  busy: boolean; hasCursor: boolean; onSelectPlan: (id: string) => void; onNext: () => void; onTop: () => void;
  currentId: string | null; playing: boolean; onPlay: (index: number) => void;
  onPause: () => void; onResume: () => void; onRetry?: (segmentId: string) => void;
  onRetryNaturally?: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const shownPercent = confirmedProgress(progress.percentComplete);
  useEffect(() => {
    const times = progress.items.filter(item => item.retryable && (item.nextRetryAt || 0) * 1000 > now).map(item => item.nextRetryAt! * 1000);
    if (!times.length) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(...times) - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [progress, now]);
  const counts = [
    ['Đang xử lý', (progress.processing || 0) + (progress.submitted || 0) + (progress.claimed || 0)],
    ['Đang chờ', progress.queued || 0], ['Lỗi', progress.failed || 0],
    ['Giới hạn', progress.blockedQuota || 0], ['Chưa rõ', progress.uncertain || 0],
  ] as const;
  const providerQuotaFailed = progress.items.some(item => item.errorCode === 'GEMINI_TTS_QUOTA');
  const spokenLang = plan.translateTo || plan.language;
  const naturalRetryItem = onRetryNaturally && progress.items.find(item =>
    item.status === 'FAILED' && !item.retryable && item.errorCode && emotionError[item.errorCode]);
  return <div className="story-run-panel">
    <div className="story-plan-brief">
      <div className="story-plan-identity">
        <strong>{voiceLabel}</strong>
        <span>{providerName(plan.provider)} · {plan.total} đoạn · {plan.totalChars.toLocaleString('vi-VN')} ký tự</span>
      </div>
      <details className="story-plan-details"><summary>Chi tiết <Icon name="chevron" size={14} /></summary>
        <dl>
          <div><dt>Ngôn ngữ</dt><dd>{languageNames[spokenLang] || spokenLang}</dd></div>
          <div><dt>Tốc độ</dt><dd>{plan.speed}×</dd></div>
          <div><dt>Sắc thái</dt><dd>{plan.style === 'auto' ? 'Tự động' : expressionName(plan.style)}</dd></div>
          {plan.style !== 'neutral' && plan.styleIntensity !== 1 &&
            <div><dt>Cường độ</dt><dd>{plan.styleIntensity}×</dd></div>}
          <div><dt>Nội dung đọc</dt><dd>{plan.textSource === 'approved_translation' ? 'Bản dịch đã duyệt'
            : plan.translateTo ? `Dịch từ ${languageNames[plan.language] || plan.language}` : 'Bản gốc'}</dd></div>
        </dl>
      </details>
    </div>
    {plan.provider === 'gemini' && <div className="story-estimates">
      <div><small>Ước tính tối thiểu</small><strong>{plan.providerCallsEstimate ?? 0} lượt Gemini TTS</strong></div>
      <div><small>Còn lại hôm nay</small><strong>{progress.providerCallsRemainingEstimate ?? '—'} lượt</strong></div>
    </div>}
    {plans.length > 1 && <details className="story-saved-plans"><summary>Các lần tạo trước ({plans.length})</summary>
      <Select label="Chọn lần tạo audio" value={plan.planId} disabled={busy} onValueChange={onSelectPlan}
        options={plans.map(item => ({ value: item.planId,
          label: `${planDate(item.createdAt)} · ${providerName(item.provider)} · ${item.total} đoạn` }))} /></details>}
    <div className="story-run-state">
      <div className="story-run-heading"><span className={`story-status story-status-${progress.status.toLowerCase()}`}>
        {statusName[progress.status] || progress.status}</span><strong>{progress.done}/{progress.total} đoạn hoàn tất</strong>
        <span>{Math.round(shownPercent)}%</span></div>
      <progress value={shownPercent} max={100} aria-label="Tiến độ audio chương"
        aria-valuetext={`${Math.round(shownPercent)} phần trăm`} />
      <div className="story-run-counts">{counts.filter(([, value]) => value > 0).map(([label, value]) => <span key={label}><strong>{value}</strong>{label}</span>)}</div>
      {progress.status === 'RUNNING' && <button type="button" className="story-pause-button" disabled={busy} onClick={onPause}>Tạm dừng</button>}
      {progress.status === 'PAUSING' && <p role="status">Đang chờ lượt đã được cấp hoàn tất; chưa hủy job đang chạy.</p>}
      {progress.recoveryReason && <p role="status">{recoveryName[progress.recoveryReason] || progress.recoveryReason}</p>}
      {['PAUSED', 'BLOCKED_QUOTA', 'NEEDS_ATTENTION'].includes(progress.status) && !providerQuotaFailed && progress.uncertain === 0 &&
        (progress.queued + progress.blockedQuota + progress.submitted + progress.processing + progress.claimed > 0) &&
        <button type="button" disabled={busy} onClick={onResume}>Tiếp tục</button>}
      {progress.uncertain > 0 && <p role="status">Có đoạn chưa xác định được kết quả. Cần đối soát trước khi gửi lại.</p>}
      <ol className="story-audio-items">{progress.items.map(item => <li key={item.segmentId}>
        <div className="story-audio-item-heading"><strong>Đoạn {item.index + 1}</strong>
          <span className={`story-status story-status-${item.status.toLowerCase()}`}>{statusName[item.status] || item.status}</span></div>
        {item.status === 'DONE' && item.audioUrl && item.jobId && <button type="button" className="story-listen-button" disabled={busy}
          aria-label={`${currentId === item.jobId && playing ? 'Tạm dừng' : 'Nghe'} đoạn ${item.index + 1}`}
          aria-pressed={currentId === item.jobId && playing} onClick={() => onPlay(item.index)}>
          <Icon name={currentId === item.jobId && playing ? 'pause' : 'play'} size={17} />
          {currentId === item.jobId && playing ? 'Đang phát' : 'Nghe'}</button>}
        {item.status === 'FAILED' && <div className="story-item-error">
          <div className="story-item-error-row">
            <div>
              <p>{item === naturalRetryItem && item.errorCode ? emotionError[item.errorCode] : itemError(item.errorCode)}</p>
              {item.retryable && <small>Lần thử {item.attemptCount || 1}/{progress.maxAttempts || 3}
                {(item.nextRetryAt || 0) * 1000 > now
                  ? ` · thử lại sau ${planDate(new Date(item.nextRetryAt! * 1000).toISOString())}` : ''}</small>}
            </div>
            {item.retryable && <button type="button" className="story-retry-button"
              disabled={busy || !onRetry || (item.nextRetryAt || 0) * 1000 > now ||
                (item.attemptCount || 0) >= (progress.maxAttempts || 3)}
              onClick={() => onRetry?.(item.segmentId)}><Icon name="reset" size={15} />Thử lại đoạn này</button>}
            {item === naturalRetryItem && <button type="button" className="story-retry-button" disabled={busy}
              onClick={onRetryNaturally}><Icon name="reset" size={15} />Thử lại với giọng tự nhiên</button>}
          </div>
          {item.errorCode?.startsWith('EMOTION_') && <details><summary>Chi tiết kỹ thuật</summary><code>{item.errorCode}</code></details>}
        </div>}
        {item.status === 'UNCERTAIN' && <small>Cần đối soát trạng thái trước khi gửi lại.</small>}
      </li>)}</ol>
    {(progress.nextCursor || hasCursor) && <div className="story-audio-pagination">
      {progress.nextCursor && <button type="button" disabled={busy} onClick={onNext}>Xem đoạn tiếp</button>}
      {hasCursor && <button type="button" disabled={busy} onClick={onTop}>Về đầu</button>}
    </div>}
    </div>
  </div>;
}
