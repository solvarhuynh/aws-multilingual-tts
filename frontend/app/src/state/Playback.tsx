import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Platform, Share } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { duration, splitSpeech, type Recording } from '../lib/model';
import { useStudio } from './Studio';
import { api, DEMO } from '../lib/api';
import { markTtsPlayable } from '../../../shared/tts-performance';
import { freshRecording } from '../../../shared/story-playback';
import { storyBatchApi } from '../lib/story-api';

function usePlaybackState() {
  const { setNotice, history, active, preferences } = useStudio();
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const queueRef = useRef<Recording[]>([]);
  const finished = useRef<string | null>(null);
  const [current, setCurrent] = useState<Recording | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [speechProgress, setSpeechProgress] = useState(0);
  const [repeat, setRepeat] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [speechLoading, setSpeechLoading] = useState(false);
  const speechLoadingRef = useRef(false);
  const shareLock = useRef(false);
  const currentRef = useRef(current);
  const token = useRef(0);
  const selection = useRef(0);
  const autoPlay = useRef(false);
  const repeatRef = useRef(repeat);
  useLayoutEffect(() => { repeatRef.current = repeat; }, [repeat]);
  const stop = useCallback(() => {
    selection.current += 1; token.current += 1; autoPlay.current = false;
    player.pause(); void Speech.stop().catch(() => {}); setSpeaking(false);
    speechLoadingRef.current = false; setSpeechLoading(false);
  }, [player]);
  const clear = useCallback((id?: string) => {
    if (id && currentRef.current?.jobId !== id) return;
    queueRef.current = [];
    stop(); currentRef.current = null; setCurrent(null); setSpeechProgress(0); player.replace(null);
  }, [player, stop]);
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
    return () => { selection.current += 1; token.current += 1; void Speech.stop().catch(() => {}); };
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability
    player.loop = repeat;
  }, [player, repeat]);
  useEffect(() => {
    if (active) return;
    const timer = setTimeout(stop, 0);
    return () => clearTimeout(timer);
  }, [active, stop]);
  useEffect(() => { clear(); }, [preferences.demoToken, clear]);
  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', next => {
      const jobId = currentRef.current?.audioUrl ? currentRef.current.jobId : null;
      if (next.error && jobId && (autoPlay.current || Platform.OS === 'web')) {
        autoPlay.current = false;
        setNotice('Chưa tải được âm thanh. Chạm phát để thử làm mới liên kết.');
      }
      if (jobId && next.isLoaded) {
        markTtsPlayable(jobId);
        if (autoPlay.current) {
          autoPlay.current = false;
          player.play();
        }
      }
    });
    return () => subscription.remove();
  }, [player, setNotice]);
  const speak = useCallback(async (record: Recording) => {
    const id = ++token.current;
    speechLoadingRef.current = true; setSpeechLoading(true);
    try {
      if (!record.text.trim()) throw new Error('Bản thu chưa có nội dung để đọc.');
      await Speech.stop();
      if (id !== token.current) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const available = await Promise.race([
        Speech.getAvailableVoicesAsync(),
        new Promise<Speech.Voice[]>(resolve => { timer = setTimeout(() => resolve([]), 4000); }),
      ]).finally(() => clearTimeout(timer));
      if (id !== token.current) return;
      const matches = available.filter(v => v.language.toLowerCase().startsWith(record.lang.slice(0, 2)));
      if (!matches.length) { setNotice('Thiết bị chưa có giọng cho ngôn ngữ này. Hãy kiểm tra cài đặt giọng đọc.'); return; }
      // Giọng thiết bị dùng để nghe thử; tên giọng máy chủ không giả làm giọng đã tải.
      const selected = matches.find(v => v.identifier === record.voice) ?? matches[0];
      const chunks = splitSpeech(record.text, Math.min(1800, Speech.maxSpeechInputLength));
      let offset = 0;
      const next = (index: number) => {
        if (id !== token.current) return;
        if (index >= chunks.length) {
          if (repeatRef.current) { offset = 0; next(0); }
          else { setSpeaking(false); setSpeechProgress(1); }
          return;
        }
        setSpeaking(true);
        Speech.speak(chunks[index], { language: record.lang, voice: selected.identifier, rate: record.speed ?? 1,
          useApplicationAudioSession: false,
          onBoundary: (event: { charIndex: number }) => { if (id === token.current) setSpeechProgress((offset + event.charIndex) / record.text.length); },
          onDone: () => { offset += chunks[index].length; next(index + 1); },
          onStopped: () => { if (id === token.current) setSpeaking(false); },
          onError: () => { if (id === token.current) { setSpeaking(false); setNotice('Chưa phát được giọng đọc. Hãy thử lại và bật âm thanh của iPhone.'); } },
        });
      };
      setSpeechProgress(0); next(0);
    } finally {
      if (id === token.current) { speechLoadingRef.current = false; setSpeechLoading(false); }
    }
  }, [setNotice]);
  const start = useCallback((record: Recording, autoplay = true) => {
    if (record.status !== 'DONE' || (!record.audioUrl && !record.local)) return false;
    finished.current = null;
    stop(); currentRef.current = record; setCurrent(record); setSpeechProgress(0);
    try {
      if (record.audioUrl) {
        autoPlay.current = autoplay && Platform.OS !== 'web';
        player.replace(record.audioUrl);
        if (autoplay && Platform.OS === 'web') player.play();
      } else if (autoplay) void speak(record).catch(() => setNotice('Không phát được giọng đọc trên máy.'));
      return true;
    } catch {
      autoPlay.current = false;
      setNotice('Không phát được âm thanh. Bạn hãy thử lại.');
      return false;
    }
  }, [player, speak, stop, setNotice]);
  const prepare = useCallback((record: Recording) => {
    queueRef.current = [];
    return start(record, false);
  }, [start]);
  const play = useCallback(async (record: Recording) => {
    if (record.status !== 'DONE') {
      setNotice(record.status === 'FAILED' ? 'Bản thu lỗi. Bạn có thể dùng lại nội dung để tạo mới.' : 'Bản thu đang được xử lý.');
      return false;
    }
    const request = ++selection.current;
    try {
      if (record.chapterAudio || (!record.audioUrl && !record.local)) {
        record = await freshRecording(record, api.job, storyBatchApi.chapterAudio);
      }
      if (request !== selection.current) return false;
      queueRef.current = record.chapterAudio ? [record] : [];
      return start(record);
    } catch (error) {
      if (request !== selection.current) return false;
      if (record.chapterAudio) throw error;
      setNotice(error instanceof Error ? error.message : 'Chưa mở được bản thu.');
      return false;
    }
  }, [start, setNotice]);
  const playQueue = useCallback(async (items: Recording[]) => {
    const record = items[0];
    if (!record) return;
    const request = ++selection.current;
    const job = await freshRecording(record, api.job, storyBatchApi.chapterAudio);
    if (request !== selection.current) return;
    queueRef.current = items;
    start(job);
  }, [start]);
  const toggle = async () => {
    const record = currentRef.current;
    if (!record) return;
    if (record.audioUrl) {
      if (status.error && !DEMO) {
        const request = ++selection.current;
        try { const job = await freshRecording(record, api.job, storyBatchApi.chapterAudio); if (request === selection.current) start(job); }
        catch { if (request === selection.current) setNotice('Chưa làm mới được liên kết. Hãy tải lại danh sách bản thu.'); }
        return;
      }
      if (status.playing) player.pause();
      else {
        try { if (status.currentTime >= status.duration - 0.1) await player.seekTo(0); player.play(); }
        catch { setNotice('Chưa phát được âm thanh.'); }
      }
    } else if (record.local) {
      if (speaking || speechLoadingRef.current) stop();
      else { try { await speak(record); } catch { setNotice('Không phát được giọng đọc trên máy.'); } }
    }
  };
  const skip = useCallback(async (direction: number) => {
    const story = queueRef.current.length > 0;
    const queue = story ? queueRef.current : history.filter(r => r.status === 'DONE');
    if (!queue.length) return;
    const index = queue.findIndex(r => r.jobId === currentRef.current?.jobId);
    const next = story ? index + direction : (Math.max(0, index) + direction + queue.length) % queue.length;
    const record = queue[next];
    if (!record) return;
    const request = ++selection.current;
    try {
      const job = record.local ? record : await freshRecording(record, api.job, storyBatchApi.chapterAudio);
      if (request === selection.current) start(job);
    } catch {
      if (request === selection.current) setNotice('Chưa mở được bản thu kế bên. Hãy thử lại.');
    }
  }, [history, start, setNotice]);
  useEffect(() => {
    if (autoPlay.current || !status.didJustFinish || repeat || !queueRef.current.length || finished.current === current?.jobId) return;
    finished.current = current?.jobId ?? null;
    void skip(1);
  }, [status.didJustFinish, repeat, current?.jobId, skip]);
  const seek = (value: number) => {
    if (current?.audioUrl && status.isLoaded) void player.seekTo(value).catch(() => setNotice('Chưa tua được âm thanh.'));
  };
  const share = async () => {
    if (!current || shareLock.current) return;
    shareLock.current = true; setSharing(true);
    let path: string | undefined;
    try {
      if (!current.audioUrl) { await Share.share({ message: current.text }); return; }
      const fresh = !DEMO && !current.local ? await freshRecording(current, api.job, storyBatchApi.chapterAudio) : current;
      if (Platform.OS === 'web') { await Share.share({ message: fresh.audioUrl! }); return; }
      path = `${FileSystem.cacheDirectory}ban-thu-${Date.now()}.mp3`;
      const result = await FileSystem.downloadAsync(fresh.audioUrl!, path);
      if (result.status !== 200) throw new Error('Tải âm thanh chưa thành công. Hãy tải lại danh sách để làm mới liên kết.');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { mimeType: 'audio/mpeg', UTI: 'public.mp3', dialogTitle: 'Lưu hoặc chia sẻ bản thu' });
      else await Share.share({ url: fresh.audioUrl! });
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Chưa chia sẻ được bản thu.'); }
    finally {
      if (path) await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
      shareLock.current = false; setSharing(false);
    }
  };
  const actions = useRef({ toggle, seek, share });
  useLayoutEffect(() => { actions.current = { toggle, seek, share }; });
  const stable = useMemo(() => ({
    toggle: () => actions.current.toggle(), seek: (value: number) => actions.current.seek(value), share: () => actions.current.share(),
  }), []);
  const playing = current?.audioUrl ? status.playing : speaking;
  const canSeek = !!current?.audioUrl && status.isLoaded;
  const loading = current?.audioUrl ? !status.error && (!status.isLoaded || status.isBuffering) : speechLoading;
  const playback = useMemo(() => ({ current, playing, play, prepare, playQueue, ...stable, stop, clear, skip, repeat, setRepeat, sharing, canSeek, loading }),
    [current, playing, play, prepare, playQueue, stable, stop, clear, skip, repeat, sharing, canSeek, loading]);
  const total = current?.audioUrl ? status.duration : duration(current?.text ?? '', current?.speed);
  const position = current?.audioUrl ? status.currentTime : speechProgress * total;
  const progress = useMemo(() => ({ position, total }), [position, total]);
  return { playback, progress };
}
type PlaybackState = ReturnType<typeof usePlaybackState>;
const Context = createContext<PlaybackState['playback'] | null>(null);
const ProgressContext = createContext<PlaybackState['progress']>({ position: 0, total: 0 });
export function PlaybackProvider({ children }: PropsWithChildren) {
  const { playback, progress } = usePlaybackState();
  return <Context.Provider value={playback}><ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider></Context.Provider>;
}
export function usePlayback() { const value = useContext(Context); if (!value) throw new Error('Thiếu PlaybackProvider'); return value; }
/** Vị trí phát đổi nhiều lần mỗi giây; chỉ thanh phát và màn phát mới đọc. */
export const usePlaybackProgress = () => useContext(ProgressContext);
