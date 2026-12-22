import { useEffect, useRef, useState } from 'react';
import { storyTranslationApi as api } from '../lib/story-translation-api';
import { languageNames } from '../../../shared/languages';
import { translateStoryChapter } from '../../../shared/story-translation-run';
import type { StoryTranslationEditorProps } from '../../../shared/story-translation';

export default function StoryTranslation({ active, chapter, targetLang, saved, loading, loadError, onSaved, onEditing, onBusy, onReload }: StoryTranslationEditorProps) {
  const [index, setIndex] = useState(0);
  const [segment, setSegment] = useState<{ revision: string; index: number; text: string } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const request = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const page = Math.min(index, Math.max(0, (saved?.segmentCount ?? 1) - 1));
  const current = segment?.revision === saved?.revision && segment?.index === page ? segment : null;
  const dirty = draft !== null && draft !== current?.text;
  useEffect(() => { onEditing(dirty); return () => onEditing(false); }, [dirty, onEditing]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  useEffect(() => {
    if (!active || !saved || current) return;
    const controller = new AbortController();
    void api.approvedSegment(chapter, page, saved.revision, controller.signal).then(value => {
      if (!controller.signal.aborted) {
        setSegment({ ...value, revision: saved.revision });
        setReadError('');
      }
    }).catch(reason => {
      if (!controller.signal.aborted) setReadError(reason.message);
    });
    return () => controller.abort();
  }, [active, chapter, current, page, saved]);

  useEffect(() => {
    if (!active) request.current?.abort();
  }, [active]);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); setError('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không hoàn tất được thao tác.'); }
    finally { locked.current = false; setBusy(false); setProgress(''); }
  }

  async function translate() {
    const controller = new AbortController();
    request.current = controller;
    setProgress('Đang dịch…');
    try {
      const result = await translateStoryChapter(api, chapter, targetLang, controller.signal, (done, total) =>
        setProgress(done === total ? 'Đang lưu bản dịch…' : `Đang dịch ${done}/${total} phần…`));
      if (!controller.signal.aborted) { setIndex(0); onSaved(result); }
    } catch (reason) {
      if (!controller.signal.aborted) throw reason;
      setError('Đã dừng dịch. Chọn Dịch để tiếp tục.');
    } finally { request.current = null; }
  }

  async function save() {
    if (!saved || !current || !draft?.trim()) return;
    const result = await api.saveApprovedSegment(chapter, page, saved, draft);
    setSegment({ revision: result.revision, index: page, text: draft });
    setDraft(null);
    onSaved(result);
  }

  function selectPage(next: number) {
    setDraft(null); setError(''); setReadError('');
    setIndex(next);
  }

  useEffect(() => {
    const stop = () => { if (document.hidden) request.current?.abort(); };
    document.addEventListener('visibilitychange', stop);
    return () => { request.current?.abort(); document.removeEventListener('visibilitychange', stop); };
  }, []);

  const lang = languageNames[targetLang] ?? targetLang;
  const pageLocked = busy || dirty || (!current && !readError);
  return <section hidden={!active} className="surface story-panel story-translation" aria-label="Bản dịch chương">
    <div className="story-translation-heading"><h2>Bản dịch · {lang}</h2>
      {!saved && !loading && !loadError && chapter.sourceLang !== targetLang && <button type="button" className="primary-button" disabled={busy}
        onClick={() => void run(translate)}>Dịch</button>}</div>
    {chapter.sourceLang === targetLang && <p className="story-hint">Chương đã dùng ngôn ngữ này.</p>}
    {loading && <p role="status">Đang kiểm tra bản dịch…</p>}
    {(error || loadError || readError) && <p className="inline-error" role="alert">{error || loadError || readError}</p>}
    {loadError && <button type="button" onClick={onReload}>Tải lại bản dịch</button>}
    {progress && <div className="story-actions"><span role="status">{progress}</span>
      <button type="button" onClick={() => request.current?.abort()}>Dừng</button></div>}
    {saved && !current && !readError && <p role="status">Đang tải đoạn dịch…</p>}
    {!!readError && <button type="button" onClick={() => { setReadError(''); onReload(); }}>Tải lại đoạn dịch</button>}
    {saved && current && <label className="story-translation-target">Nội dung bản dịch
      <textarea aria-label="Nội dung bản dịch" value={draft ?? current.text} maxLength={10000} readOnly={busy}
        onChange={event => setDraft(event.target.value)} /></label>}
    {saved && saved.segmentCount > 1 && <div className="story-translation-pager" aria-label="Chọn đoạn dịch">
      <button type="button" disabled={pageLocked || page === 0} onClick={() => selectPage(page - 1)}>Trước</button>
      <span>Đoạn {page + 1}/{saved.segmentCount}</span>
      <button type="button" disabled={pageLocked || page + 1 === saved.segmentCount} onClick={() => selectPage(page + 1)}>Sau</button>
    </div>}
    {dirty && <div className="story-actions">
      <button type="button" className="primary-button" disabled={busy || !draft?.trim()} onClick={() => void run(save)}>
        {busy ? 'Đang lưu…' : 'Lưu bản chỉnh'}</button>
      <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(''); onReload(); }}>Bỏ thay đổi</button>
    </div>}
  </section>;
}