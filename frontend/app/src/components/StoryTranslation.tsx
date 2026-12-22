import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { Action, Label } from './ui';
import { StoryError, StoryInput, storyStyles as styles } from './StoryControls';
import { storyTranslationApi as api } from '../lib/story-api';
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
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') request.current?.abort(); });
    return () => { request.current?.abort(); subscription.remove(); };
  }, []);

  const lang = languageNames[targetLang] ?? targetLang;
  const pageLocked = busy || dirty || (!current && !readError);
  return <View style={active ? { gap: 16 } : { display: 'none' }}>
    <Label size={20} weight="600">Bản dịch · {lang}</Label>
    {chapter.sourceLang === targetLang && <Label muted>Chương đã dùng ngôn ngữ này.</Label>}
    {loading && <Label muted>Đang kiểm tra bản dịch…</Label>}
    <StoryError text={error || loadError || readError} />
    {!!loadError && <Action onPress={onReload}>Tải lại bản dịch</Action>}
    {!saved && !loading && !loadError && chapter.sourceLang !== targetLang &&
      <Action primary disabled={busy} onPress={() => void run(translate)}>Dịch</Action>}
    {!!progress && <View style={styles.row} accessibilityLiveRegion="polite"><Label>{progress}</Label>
      <Action onPress={() => request.current?.abort()}>Dừng</Action></View>}
    {saved && !current && !readError && <Label muted>Đang tải đoạn dịch…</Label>}
    {!!readError && <Action onPress={() => { setReadError(''); onReload(); }}>Tải lại đoạn dịch</Action>}
    {saved && current && <StoryInput label="Nội dung bản dịch" multiline value={draft ?? current.text} onChangeText={setDraft}
      editable={!busy} maxLength={10000} style={{ minHeight: 180, maxHeight: 440 }} />}
    {saved && saved.segmentCount > 1 && <View style={styles.row}>
      <Action disabled={pageLocked || page === 0} onPress={() => selectPage(page - 1)}>Trước</Action>
      <Label muted>Đoạn {page + 1}/{saved.segmentCount}</Label>
      <Action disabled={pageLocked || page + 1 === saved.segmentCount} onPress={() => selectPage(page + 1)}>Sau</Action>
    </View>}
    {dirty && <View style={styles.row}>
      <Action primary disabled={busy || !draft?.trim()} onPress={() => void run(save)}>{busy ? 'Đang lưu…' : 'Lưu bản chỉnh'}</Action>
      <Action disabled={busy} onPress={() => { setDraft(null); setError(''); onReload(); }}>Bỏ thay đổi</Action>
    </View>}
  </View>;
}