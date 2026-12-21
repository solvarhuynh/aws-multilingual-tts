import { providerName, storyProviders } from '../../../shared/voices';
import { useEffect, useRef, useState } from 'react';
import { api, DEMO } from '../lib/api';
import type { Language } from '../lib/types';
import type { StoryChapter, StoryChapterAudio, StoryPlan, StoryProgress } from '../../../shared/story';
import { storyBatchApi, type PlanInput } from '../lib/story-batch-api';
import { languageNames } from '../../../shared/languages';
import StoryRunProgress from '../components/StoryRunProgress';
import StoryAudioSettings, { voiceName } from '../components/StoryAudioSettings';
import { chapterRecording, storyListeningQueue, storyQueuePages } from '../../../shared/story-playback';
import { useStoryPlayback } from '../hooks/StoryPlayback';
import { Icon } from '../components/ui';

const message = (error: unknown) => error instanceof Error ? error.message : 'Chưa hoàn tất thao tác.';
const canRestartChapter = (progress: StoryProgress) =>
  ['FAILED', 'NEEDS_ATTENTION', 'BLOCKED_QUOTA', 'PAUSED'].includes(progress.status) &&
  progress.recoveryReason !== 'PLAN_STALE' && progress.failed > 0 && progress.uncertain === 0 &&
  progress.claimed + progress.submitted + progress.processing === 0;

export default function StoryAudio({ chapter, dirty, targetLang, approvedRevision }: {
  chapter: StoryChapter; dirty: boolean; targetLang?: string; approvedRevision?: string;
}) {
  const playback = useStoryPlayback();
  const [reload, setReload] = useState(0);
  const [ready, setReady] = useState(false);
  const [catalog, setCatalog] = useState<Language[]>([]);
  const [plans, setPlans] = useState<StoryPlan[]>([]);
  const [plan, setPlan] = useState<StoryPlan | null>(null);
  const [progress, setProgress] = useState<StoryProgress | null>(null);
  const [chapterAudio, setChapterAudio] = useState<StoryChapterAudio | null>(null);
  const [quota, setQuota] = useState<number | null>(null);
  const [preferredProvider, setProvider] = useState<'azure' | 'gemini' | 'polly'>('azure');
  const [voice, setVoice] = useState('');
  const [speed, setSpeed] = useState(0.9);
  const [style, setStyle] = useState('neutral');
  const [intensity, setIntensity] = useState(1);
  const [readLang, setReadLang] = useState(chapter.sourceLang);
  const [useApproved, setUseApproved] = useState(false);
  const translated = Boolean(useApproved && approvedRevision);
  const outputLang = translated ? targetLang || chapter.sourceLang : readLang;
  const options = storyProviders(catalog, outputLang);
  const provider = options.includes(preferredProvider) ? preferredProvider : options[0] ?? 'azure';
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (DEMO) return;
    let live = true;
    setError(''); setReady(false); setPlans([]); setPlan(null); setProgress(null); setCursor(undefined);
    Promise.all([api.voices(), storyBatchApi.plans(chapter)]).then(async ([voices, list]) => {
      if (!live) return;
      setCatalog(voices.filter(item => ['azure', 'gemini', 'polly'].includes(item.provider) && item.available !== false));
      setPlans(list.items); setQuota(list.quotaRemainingEstimate);
      const latest = list.items[0] ?? null;
      setPlan(latest);
      if (latest) {
        const saved = await storyBatchApi.progress(chapter, latest.planId);
        const audio = await storyBatchApi.chapterAudio(chapter, latest.planId);
        if (live) { setProgress(saved); setChapterAudio(audio); }
      }
      if (live) setReady(true);
    }).catch(err => { if (live) setError(message(err)); });
    return () => { live = false; };
  }, [chapter.chapterId, chapter.revision, reload]);

  useEffect(() => {
    const first = catalog.find(item => item.lang === outputLang && item.provider === provider && item.voices.length);
    const preferred = first?.voices.reduce((best, item) => (item.styles?.length || 0) >
      (best.styles?.length || 0) ? item : best, first.voices[0]);
    setVoice(preferred?.id ?? ''); setSpeed(0.9); setStyle('neutral'); setIntensity(1);
  }, [catalog, outputLang, provider]);

  useEffect(() => {
    if (!plan || !['RUNNING', 'PAUSING'].includes(progress?.status || '')) return;
    const controller = new AbortController();
    let live = true;
    let visible = document.visibilityState !== 'hidden';
    let inFlight = false;
    let activeStatus = progress?.status || '';
    let timer: ReturnType<typeof setTimeout>;
    let delay = 4000;
    const poll = async () => {
      if (!live || !visible || inFlight) return;
      inFlight = true;
      try {
        let next = await storyBatchApi.progress(chapter, plan.planId, undefined, controller.signal);
        if (next.status === 'RUNNING' && next.queued > 0 &&
            next.claimed + next.submitted + next.processing === 0)
          next = await storyBatchApi.tick(chapter, plan.planId, controller.signal);
        if (!live) return;
        setProgress(next); setCursor(undefined); setQuota(next.quotaRemainingEstimate); setError('');
        activeStatus = next.status;
        delay = 4000;
      } catch (err) {
        if (!live) return;
        setError(message(err)); delay = Math.min(delay * 2, 30000);
      } finally {
        inFlight = false;
        if (visible && ['RUNNING', 'PAUSING'].includes(activeStatus))
          timer = setTimeout(poll, delay);
      }
    };
    const onVisibility = () => {
      visible = document.visibilityState !== 'hidden';
      if (!visible) clearTimeout(timer);
      else void poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    timer = setTimeout(poll, delay);
    return () => { live = false; controller.abort(); clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility); };
  }, [chapter.chapterId, plan?.planId, progress?.status]);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try { await action(); } catch (err) { setError(message(err)); }
    finally { locked.current = false; setBusy(false); }
  }

  async function selectPlan(id: string) {
    const chosen = plans.find(item => item.planId === id);
    if (!chosen) return;
    const [saved, audio] = await Promise.all([
      storyBatchApi.progress(chapter, id), storyBatchApi.chapterAudio(chapter, id),
    ]);
    setPlan(chosen); setProgress(saved); setCursor(undefined); setChapterAudio(audio);
  }

  async function control(action: 'pause' | 'resume', segmentId?: string) {
    if (!plan) return;
    const next = action === 'pause' ? await storyBatchApi.pause(chapter, plan.planId)
      : segmentId ? await storyBatchApi.retry(chapter, plan.planId, segmentId)
        : await storyBatchApi.resume(chapter, plan.planId);
    setProgress(next); setQuota(next.quotaRemainingEstimate); setCursor(undefined);
  }

  async function createAndStart(input: PlanInput, recoveryOf?: StoryPlan) {
    const created = await storyBatchApi.create(chapter, input);
    if (recoveryOf && (created.sourceChapterRevision !== recoveryOf.sourceChapterRevision ||
        (input.textSource === 'approved_translation' && created.translationRevision !== recoveryOf.translationRevision))) {
      throw new Error('Nội dung chương hoặc bản dịch đã thay đổi. Tải lại chương trước khi tạo audio.');
    }
    const draft = await storyBatchApi.progress(chapter, created.planId);
    const audio = draft.status === 'DRAFT' ? null : await storyBatchApi.chapterAudio(chapter, created.planId);
    setPlan(created); setChapterAudio(audio); setCursor(undefined);
    setProgress(draft); setQuota(draft.quotaRemainingEstimate);
    setPlans(items => [created, ...items.filter(item => item.planId !== created.planId)]);
    if (draft.status !== 'DRAFT') return;

    const estimate = created.provider === 'gemini'
      ? `\nƯớc tính ${created.providerCallsEstimate ?? 0} lượt Gemini TTS; còn khoảng ${draft.providerCallsRemainingEstimate ?? 'không rõ'} lượt hôm nay.` : '';
    if (!recoveryOf && !window.confirm(`Tạo ${created.total} bản thu bằng ${providerName(created.provider)}?${estimate}`)) return;
    const next = await storyBatchApi.start(chapter, created.planId);
    setProgress(next); setQuota(next.quotaRemainingEstimate);
    const list = await storyBatchApi.plans(chapter); setPlans(list.items);
  }

  async function retryNaturally(failedPlan: StoryPlan) {
    const latest = await storyBatchApi.progress(chapter, failedPlan.planId);
    if (!canRestartChapter(latest)) {
      setProgress(latest); setQuota(latest.quotaRemainingEstimate); setCursor(undefined);
      return;
    }
    const finished = latest.done ? ` ${latest.done} đoạn đã xong vẫn còn ở lượt cũ và sẽ được đọc lại trong lượt mới.` : '';
    if (!window.confirm(`Tạo lượt audio mới cho cả chương (${latest.total} đoạn) với sắc thái Tự nhiên?${finished}`)) return;
    await createAndStart({
      provider: failedPlan.provider, voice: failedPlan.voice, speed: failedPlan.speed, style: 'neutral', styleIntensity: 1,
      textSource: failedPlan.textSource || 'original', translateTo: failedPlan.translateTo ?? null,
    }, failedPlan);
  }

  async function buildChapterAudio() {
    if (!plan || !progress || progress.done !== progress.total) return;
    for (let step = 0; step < 40; step++) {
      const next = await storyBatchApi.advanceChapterAudio(chapter, plan.planId);
      setChapterAudio(next);
      if (next.status === 'DONE' || next.status === 'MISSING') return;
    }
  }

  const language = catalog.find(item => item.provider === provider && item.lang === outputLang);
  const input: PlanInput = { provider, voice, speed, style, styleIntensity: intensity,
    translateTo: translated || outputLang === chapter.sourceLang ? null : outputLang,
    textSource: translated ? 'approved_translation' : 'original' };
  const samePlan = !!plan && plan.sourceChapterRevision === chapter.revision && plan.provider === provider &&
    plan.voice === voice && plan.speed === speed && plan.style === style && plan.styleIntensity === intensity &&
    (plan.translateTo || null) === input.translateTo && (plan.textSource || 'original') === input.textSource &&
    (plan.textSource !== 'approved_translation' || plan.translationRevision === approvedRevision);
  const savedLang = plan && (plan.translateTo || plan.language);
  const savedVoice = catalog.find(item => item.provider === plan?.provider && item.lang === savedLang)
    ?.voices.find(item => item.id === plan?.voice);
  const canRetry = ready && !dirty && !!plan && !!progress && !progress.uncertain &&
    progress.status !== 'STALE' && progress.status !== 'UNCERTAIN' && progress.recoveryReason !== 'PLAN_STALE' &&
    (plan.textSource === 'approved_translation' || plan.sourceChapterRevision === chapter.revision);
  const canRetryNaturally = canRetry && plan.provider === 'azure' && plan.style === 'auto' &&
    plan.sourceChapterRevision === chapter.revision && canRestartChapter(progress) &&
    (plan.textSource !== 'approved_translation' || (!!approvedRevision && plan.translationRevision === approvedRevision));
  const sourceLocked = busy || ['RUNNING', 'PAUSING'].includes(progress?.status || '');
  const canGenerate = ready && !busy && !dirty && !progress?.uncertain && !!voice && !!chapter.segmentCount &&
    !['RUNNING', 'PAUSING', 'UNCERTAIN'].includes(progress?.status || '') &&
    Number.isFinite(speed) && speed >= 0.7 && speed <= 1.2 &&
    !(samePlan && !!progress && progress.status !== 'DRAFT');
  const setup = <div className="story-generation">
      {dirty && <p className="story-hint">Lưu nội dung chương trước khi tạo audio.</p>}
      {approvedRevision && <div className="story-audio-source" role="group" aria-label="Nội dung đọc">
        <button type="button" aria-pressed={!translated} disabled={sourceLocked} onClick={() => setUseApproved(false)}>Bản gốc</button>
        <button type="button" aria-label="Bản dịch đã duyệt" aria-pressed={translated} disabled={sourceLocked}
          onClick={() => setUseApproved(true)}>Bản dịch</button>
      </div>}
      {plan?.textSource === 'approved_translation' && approvedRevision && plan.translationRevision !== approvedRevision &&
        <p className="story-hint">Bản dịch đã duyệt mới hơn kế hoạch audio này. Tạo kế hoạch mới để đọc bản mới.</p>}
      <details className="story-voice-options"><summary><Icon name="mic" size={18} />
        <span>{language?.voices.find(item => item.id === voice)?.name || voice || 'Chọn giọng kể'}</span>
        <small>{providerName(provider)} · {speed}×</small><Icon name="chevron" size={16} /></summary>
      {targetLang && targetLang !== chapter.sourceLang && !translated && <label className="story-read-language">Ngôn ngữ đọc
        <select aria-label="Ngôn ngữ đọc" value={readLang} disabled={busy} onChange={event => setReadLang(event.target.value)}>
          {[chapter.sourceLang, targetLang].map(code => <option key={code} value={code}>{languageNames[code] || code}</option>)}
        </select></label>}
      <StoryAudioSettings options={options} language={language} outputLang={outputLang} provider={provider} voice={voice}
        speed={speed} style={style} intensity={intensity} onProvider={setProvider}
        onVoice={value => { setVoice(value); setStyle('neutral'); setIntensity(1); }} onSpeed={setSpeed}
        onStyle={value => { setStyle(value); setIntensity(1); }} onIntensity={setIntensity} /></details>
      <div className="story-audio-summary"><span>{chapter.segmentCount} đoạn</span>
        <span>{chapter.textLength.toLocaleString('vi-VN')} ký tự</span>
        {quota !== null && <span>Còn {quota.toLocaleString('vi-VN')} ký tự hôm nay</span>}</div>
      <button type="button" className="primary-button" disabled={!canGenerate} onClick={() => void run(() => createAndStart(input))}>
        <Icon name="wave" size={18} />{busy ? 'Đang chuẩn bị…' : 'Tạo giọng kể'}
      </button>
  </div>;
  return <section className="story-audio" aria-label="Tạo audio chương">
    <div className="story-audio-heading"><h3>Giọng kể</h3>
      <span>{outputLang !== chapter.sourceLang
        ? `${languageNames[chapter.sourceLang] || chapter.sourceLang} → ${languageNames[outputLang] || outputLang}`
        : languageNames[outputLang] || outputLang}</span></div>
    {DEMO ? <p>Cần kết nối backend để tạo audio chương.</p> : <>
      {error && <div role="alert" className="inline-error">{error}{!ready && <button type="button" onClick={() => setReload(value => value + 1)}>Tải lại chương</button>}</div>}
      {!ready && !error && <p role="status" className="story-hint">Đang tải chương…</p>}
      {!progress?.done && setup}
      {plan && progress && <StoryRunProgress plan={plan} progress={progress} plans={plans}
        voiceLabel={savedVoice ? voiceName(savedVoice.name, plan.voice, savedVoice.gender, savedLang || '') : plan.voice}
        busy={busy} hasCursor={!!cursor} currentId={playback.currentId} playing={playback.playing}
        onPlay={index => void run(async () => {
          const first = await storyBatchApi.progress(chapter, plan.planId);
          const items = await storyQueuePages(first, cursor => storyBatchApi.progress(chapter, plan.planId, cursor));
          const queue = storyListeningQueue(chapter, plan, items, index);
          if (!queue.length) throw new Error('Đoạn này chưa sẵn sàng. Hãy làm mới chương.');
          await playback.play(queue);
        })}
        onPause={() => void run(() => control('pause'))}
        onResume={() => void run(() => control('resume'))}
        onRetry={canRetry ? id => void run(() => control('resume', id)) : undefined}
        onRetryNaturally={canRetryNaturally ? () => void run(() => retryNaturally(plan)) : undefined}
        onSelectPlan={id => void run(() => selectPlan(id))}
        onNext={() => void run(async () => {
          const next = await storyBatchApi.progress(chapter, plan.planId, progress.nextCursor!);
          setProgress(next); setCursor(progress.nextCursor!);
        })}
        onTop={() => void run(async () => { setProgress(await storyBatchApi.progress(chapter, plan.planId)); setCursor(undefined); })} />}
      {!!progress?.done && <details className="story-create-options"><summary>Giọng kể & tạo mới</summary>{setup}</details>}
      {plan && progress && progress.total > 0 && progress.done === progress.total && <div className="story-merge">
        {chapterAudio?.status === 'DONE' && <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(async () => {
            const fresh = await storyBatchApi.chapterAudio(chapter, plan.planId); setChapterAudio(fresh);
            await playback.play([chapterRecording(chapter, plan, fresh)]);
          })}><Icon name={playback.currentId === `chapter-${plan.planId}` && playback.playing ? 'pause' : 'play'} size={16} />
          {playback.currentId === `chapter-${plan.planId}` && playback.playing ? 'Tạm dừng' : 'Nghe cả chương'}</button>}
        {chapterAudio?.status !== 'DONE' && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(buildChapterAudio)}>
          {busy ? `Đang ghép ${chapterAudio?.processed ?? 0}/${progress.total} đoạn…` : 'Tạo MP3 chương'}
        </button>}
        {chapterAudio?.status === 'DONE' && chapterAudio.downloadUrl && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(async () => {
          const fresh = await storyBatchApi.chapterAudio(chapter, plan.planId); setChapterAudio(fresh);
          if (!fresh.downloadUrl) throw new Error('MP3 chương chưa sẵn sàng để tải.');
          window.location.assign(fresh.downloadUrl);
        })}>Tải MP3 chương</button>}
        {chapterAudio?.status === 'MISSING' && <small>{chapterAudio.error}</small>}
      </div>}
    </>}
  </section>;
}
