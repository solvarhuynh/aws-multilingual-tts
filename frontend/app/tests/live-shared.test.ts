import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_LIVE_PREFERENCES, LIVE_LANGUAGE_CODES, LIVE_VOICES, MAX_LIVE_TURNS, checkedLivePreferences, finalizeLiveTurn,
  liveHistoryTurns, liveLanguageSwap, liveSocketUrl, liveStartMessage, parseLiveEvent, upsertLiveTurn, type LiveTurn,
} from '../../shared/live';
import { encodeBase64, decodeBase64, levelAt, levelTrack, MicSignal, pcmToWav, replySamples } from '../../shared/live-pcm';
import { LiveRecordings } from '../../shared/live-recordings';
import { HearingGate, IDLE_ORB, createLiveOrb } from '../../shared/live-orb';
import { LiveSession, type LiveSessionState, type LiveSessionCallbacks } from '../../shared/live-session';
import { createLiveWebAudio, type LiveAudio } from '../../shared/live-web-audio';

test('Cài đặt Live: dữ liệu hỏng dùng mặc định, đổi ngôn ngữ tránh trùng nguồn và đích', () => {
  assert.deepEqual(checkedLivePreferences(null), DEFAULT_LIVE_PREFERENCES);
  assert.deepEqual(checkedLivePreferences({ mode: 'x', sourceLang: 'vi-VN', targetLang: 'vi-VN', voice: 'nope', context: '  a  b ' }),
    { ...DEFAULT_LIVE_PREFERENCES, context: 'a b' });
  assert.equal(checkedLivePreferences({ voice: LIVE_VOICES[2].id }).voice, LIVE_VOICES[2].id);
  const same = liveLanguageSwap(DEFAULT_LIVE_PREFERENCES, 'target', 'vi-VN');
  assert.deepEqual([same.sourceLang, same.targetLang], ['en-US', 'vi-VN']);
  const source = liveLanguageSwap(DEFAULT_LIVE_PREFERENCES, 'source', 'ja-JP');
  assert.deepEqual([source.sourceLang, source.targetLang], ['ja-JP', 'en-US']);
  assert.equal(liveLanguageSwap(DEFAULT_LIVE_PREFERENCES, 'target', 'xx'), DEFAULT_LIVE_PREFERENCES);
});

test('Trợ lý gửi một ngôn ngữ giao tiếp và giữ riêng cặp phiên dịch', () => {
  const old = checkedLivePreferences({ mode: 'assistant', sourceLang: 'ja-JP', targetLang: 'en-US' });
  assert.equal(old.assistantLang, 'ja-JP');
  const changed = liveLanguageSwap(old, 'source', 'vi-VN');
  assert.equal(changed.sourceLang, 'ja-JP');
  assert.equal(changed.targetLang, 'en-US');
  assert.equal(liveLanguageSwap(changed, 'target', 'fr-FR'), changed);
  const message = JSON.parse(liveStartMessage(changed, []));
  assert.equal(message.lang, 'vi-VN');
  assert.equal(message.sourceLang, undefined);
  assert.equal(message.targetLang, undefined);
  assert.equal(JSON.parse(liveStartMessage(changed, [], 'member-example')).token, 'member-example');
});

test('Lời thoại Live: bản chụp từng phần được thay, lượt người nói đứng trước, chốt không đổi nếu không cần', () => {
  let turns: LiveTurn[] = [];
  turns = upsertLiveTurn(turns, { turnId: 't1', role: 'assistant', text: 'Hel', final: false });
  turns = upsertLiveTurn(turns, { turnId: 't1', role: 'user', text: 'Xin chào', final: false });
  turns = upsertLiveTurn(turns, { turnId: 't1', role: 'assistant', text: 'Hello', final: false });
  assert.deepEqual(turns.map((item) => [item.role, item.text]), [['user', 'Xin chào'], ['assistant', 'Hello']]);
  const same = upsertLiveTurn(turns, { turnId: 't1', role: 'assistant', text: 'Hello', final: false });
  assert.equal(same, turns);
  turns = finalizeLiveTurn(turns, 't1');
  assert.ok(turns.every((item) => item.final));
  assert.equal(finalizeLiveTurn(turns, 't1'), turns);
  turns = upsertLiveTurn(turns, { turnId: 't2', role: 'assistant', text: 'oops', final: true });
  turns = upsertLiveTurn(turns, { turnId: 't2', role: 'assistant', text: '', final: true });
  assert.equal(turns.some((item) => item.turnId === 't2'), false);
  for (let index = 0; index < MAX_LIVE_TURNS + 10; index++) {
    turns = upsertLiveTurn(turns, { turnId: `x${index}`, role: 'user', text: `câu ${index}`, final: true });
  }
  assert.equal(turns.length, MAX_LIVE_TURNS);
  assert.equal(turns.at(-1)?.text, `câu ${MAX_LIVE_TURNS + 9}`);
});

test('Ngữ cảnh mở lại phiên chỉ gồm lượt đã chốt và tối đa 12 lượt', () => {
  const turns: LiveTurn[] = [];
  for (let index = 0; index < 16; index++) turns.push({ turnId: `t${index}`, role: index % 2 ? 'assistant' : 'user', text: `câu ${index}`, final: true });
  turns.push({ turnId: 'partial', role: 'user', text: 'đang nói', final: false });
  const history = liveHistoryTurns(turns);
  assert.equal(history.length, 12);
  assert.equal(history[0].text, 'câu 4');
  assert.ok(history.every((item) => item.text !== 'đang nói'));
  const message = JSON.parse(liveStartMessage({ ...DEFAULT_LIVE_PREFERENCES, context: ' họp  với  Minh ' }, turns));
  assert.equal(message.type, 'start');
  assert.equal(message.context, 'họp với Minh');
  assert.equal(message.voice, DEFAULT_LIVE_PREFERENCES.voice);
  assert.equal(message.history.length, 12);
});

test('URL WebSocket Live dựng từ proxy web hoặc API LAN và mã hóa mã truy cập', () => {
  assert.equal(liveSocketUrl('/api', 'abc', 'http://127.0.0.1:5173'), 'ws://127.0.0.1:5173/api/live?token=abc');
  assert.equal(liveSocketUrl('http://192.168.1.5:8000', ''), 'ws://192.168.1.5:8000/live');
  assert.equal(liveSocketUrl('https://tts.example.com/api/', 'a b'), 'wss://tts.example.com/api/live');
  assert.throws(() => liveSocketUrl('', ''));
});

test('Sự kiện Live: chấp nhận gói đúng và bỏ qua gói méo', () => {
  assert.deepEqual(parseLiveEvent({ type: 'ready', model: 'gemini-3.8-live', mode: 'assistant', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Kore', remainingSeconds: 120 }),
    { type: 'ready', model: 'gemini-3.8-live', mode: 'assistant', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Kore', remainingSeconds: 120 });
  assert.deepEqual(parseLiveEvent('{"type":"transcript","turnId":"t1","role":"user","text":"hi","final":false}'),
    { type: 'transcript', turnId: 't1', role: 'user', text: 'hi', final: false });
  assert.equal(parseLiveEvent({ type: 'audio', data: '' }), null);
  assert.equal(parseLiveEvent({ type: 'transcript', turnId: 't1', role: 'system', text: 'hi', final: false }), null);
  assert.equal(parseLiveEvent({ type: 'config', targetLang: 'bad' }), null);
  assert.equal(parseLiveEvent('not json'), null);
  assert.deepEqual(parseLiveEvent({ type: 'error', code: 'X', message: 'lỗi' }), { type: 'error', code: 'X', message: 'lỗi', retryable: false });
  assert.equal(LIVE_LANGUAGE_CODES.includes('vi-VN'), true);
});

test('PCM Live: base64 thuần JS, WAV hợp lệ và âm lượng được chuẩn hóa', () => {
  const pcm = new Uint8Array([0, 0, 1, 0, 2, 0, 255, 127]);
  const encoded = encodeBase64(pcm);
  assert.equal(encoded, Buffer.from(pcm).toString('base64'));
  assert.deepEqual(decodeBase64(encoded), pcm);
  assert.equal(decodeBase64('not base64!'), null);
  assert.equal(decodeBase64('AAA'), null);
  const wav = pcmToWav(pcm, 24000);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
  assert.equal(wav.length, 44 + pcm.length);
  assert.equal(new DataView(wav.buffer).getUint32(24, true), 24000);
  const float = replySamples(new Uint8Array([100, 0, 100, 0, 100, 0, 100, 0]), 24000);
  assert.equal(float.length, 4);
  assert.ok(float.every((value) => value >= -1 && value <= 1));
  const signal = new MicSignal();
  const frame = signal.process(new Uint8Array(1280).fill(3), 16000);
  assert.equal(frame.pcm.length, 1280);
  assert.ok(frame.rms >= 0);
});

class FakeSocket {
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  message(event: unknown) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  get sentJson() {
    return this.sent.map((item) => JSON.parse(item));
  }
}

function sessionFixture() {
  FakeSocket.instances = [];
  const state: LiveSessionState = { phase: 'idle', turns: [], muted: false, speaking: false, remaining: null, error: '', notice: '', ended: '' };
  const audioCalls: string[] = [];
  let mic: LiveSessionCallbacks | null = null;
  let interrupted = 0;
  const targets: string[] = [];
  const createAudio = (callbacks: LiveSessionCallbacks): LiveAudio => {
    mic = callbacks;
    return {
      async start() { audioCalls.push('start'); },
      mute(value: boolean) { audioCalls.push(`mute:${value}`); },
      play(pcm: Uint8Array) { audioCalls.push(`play:${pcm.length}`); },
      flush() { audioCalls.push('flush'); },
      interrupt() { interrupted++; audioCalls.push('interrupt'); },
      close() { audioCalls.push('close'); },
    };
  };
  const session = new LiveSession({
    preferences: DEFAULT_LIVE_PREFERENCES,
    endpoint: () => 'ws://test/live',
    createAudio,
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    onChange: (patch) => Object.assign(state, patch),
    onTargetLanguage: (lang) => targets.push(lang),
  });
  return { session, state, audioCalls, FakeSocket, mic: () => mic!, targets, interrupted: () => interrupted };
}

test('Trợ lý nhận biết relay cũ yêu cầu ngôn ngữ đích, phiên dịch vẫn báo lỗi gốc', () => {
  const legacyError = 'Ngôn ngữ nguồn hoặc ngôn ngữ đích chưa được hỗ trợ.';
  for (const mode of ['assistant', 'interpret'] as const) {
    const { session, state, FakeSocket } = sessionFixture();
    session.updatePreferences({ ...DEFAULT_LIVE_PREFERENCES, mode });
    session.start();
    const socket = FakeSocket.instances[0];
    socket.open();
    socket.message({ type: 'error', code: 'LIVE_BAD_REQUEST', message: legacyError });
    assert.equal(state.phase, 'idle');
    if (mode === 'assistant') assert.match(state.error, /npm run dev/);
    else assert.equal(state.error, legacyError);
  }
});

test('Phiên Live: mở phiên, truyền audio, nhận lời thoại và phát giọng trả lời', async () => {
  const { session, state, audioCalls, FakeSocket, mic } = sessionFixture();
  session.start();
  assert.equal(state.phase, 'connecting');
  const socket = FakeSocket.instances[0];
  assert.equal(socket.url, 'ws://test/live');
  socket.open();
  const start = socket.sentJson[0];
  assert.equal(start.type, 'start');
  assert.equal(start.sourceLang, 'vi-VN');
  assert.deepEqual(start.history, []);
  socket.message({ type: 'ready', model: 'gemini-3.8-live', mode: 'interpret', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Erinome', remainingSeconds: 300 });
  await Promise.resolve();
  assert.equal(state.phase, 'live');
  assert.equal(state.remaining, 300);
  assert.ok(audioCalls.includes('start'));

  mic().microphone(new Uint8Array([1, 0, 2, 0]), 16000);
  const audio = socket.sentJson.find((item) => item.type === 'audio');
  assert.equal(audio.rate, 16000);
  assert.deepEqual([...decodeBase64(audio.data)!], [1, 0, 2, 0]);

  socket.message({ type: 'transcript', turnId: 't1', role: 'user', text: 'Xin chào', final: false });
  socket.message({ type: 'transcript', turnId: 't1', role: 'assistant', text: 'Hello', final: false });
  socket.message({ type: 'audio', data: encodeBase64(new Uint8Array([7, 0, 8, 0])) });
  socket.message({ type: 'audio_end', turnId: 't1' });
  socket.message({ type: 'turn_end', turnId: 't1' });
  assert.equal(state.turns.length, 2);
  assert.ok(state.turns.every((turn) => turn.final));
  assert.ok(audioCalls.includes('play:4'));
  assert.ok(audioCalls.includes('flush'));

  socket.message({ type: 'interrupted', turnId: 't1' });
  assert.ok(audioCalls.includes('interrupt'));
});

test('Phiên Live: tắt micro, đổi ngôn ngữ đích giữa phiên và kết thúc gửi finish', () => {
  const { session, state, FakeSocket, targets } = sessionFixture();
  session.start();
  const socket = FakeSocket.instances[0];
  socket.open();
  socket.message({ type: 'ready', mode: 'interpret', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Erinome', remainingSeconds: 60 });
  session.toggleMute();
  assert.equal(state.muted, true);
  session.updateTargetLanguage('ja-JP');
  assert.deepEqual(socket.sentJson.at(-1), { type: 'update', targetLang: 'ja-JP' });
  socket.message({ type: 'config', targetLang: 'ja-JP' });
  assert.deepEqual(targets, ['ja-JP']);
  session.stop();
  assert.deepEqual(socket.sentJson.at(-1), { type: 'finish' });
  assert.equal(state.phase, 'idle');
  assert.equal(socket.readyState, 3);
});

test('Phiên Live: Gemini làm mới phiên thì nối lại và gửi lời thoại đã chốt làm ngữ cảnh', async () => {
  const { session, state, FakeSocket } = sessionFixture();
  session.start();
  const first = FakeSocket.instances[0];
  first.open();
  first.message({ type: 'ready', mode: 'interpret', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Erinome', remainingSeconds: 60 });
  first.message({ type: 'transcript', turnId: 't1', role: 'user', text: 'Câu một', final: true });
  first.message({ type: 'transcript', turnId: 't1', role: 'assistant', text: 'Sentence one', final: true });
  first.message({ type: 'turn_end', turnId: 't1' });
  first.message({ type: 'ended', reason: 'provider_restart' });
  await Promise.resolve();
  assert.equal(FakeSocket.instances.length, 2);
  const second = FakeSocket.instances[1];
  second.open();
  const message = second.sentJson[0];
  assert.deepEqual(message.history, [{ role: 'user', text: 'Câu một' }, { role: 'assistant', text: 'Sentence one' }]);
  second.message({ type: 'ready', mode: 'interpret', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Erinome', remainingSeconds: 55 });
  assert.equal(state.phase, 'live');
});

test('Phiên Live: nối lại giữ trạng thái tắt micro và bỏ gói âm thanh từ phiên cũ', () => {
  const { session, state, FakeSocket, mic, audioCalls } = sessionFixture();
  const ready = { type: 'ready', mode: 'interpret', sourceLang: 'vi-VN', targetLang: 'en-US', voice: 'Erinome', remainingSeconds: 60 };
  session.start();
  const first = FakeSocket.instances[0];
  first.open();
  first.message(ready);
  const previous = mic();
  session.toggleMute();
  first.message({ type: 'ended', reason: 'provider_restart' });
  const second = FakeSocket.instances[1];
  second.open();
  second.message(ready);

  const pcm = new Uint8Array([1, 0]);
  const sentAudio = () => second.sentJson.filter(item => item.type === 'audio').length;
  assert.equal(state.muted, true);
  mic().microphone(pcm, 16000);
  assert.equal(sentAudio(), 0);
  assert.deepEqual(audioCalls.slice(-2), ['mute:true', 'start']);
  session.toggleMute();
  previous.microphone(pcm, 16000);
  assert.equal(sentAudio(), 0);
  mic().microphone(pcm, 16000);
  assert.equal(sentAudio(), 1);
  session.dispose();
});

test('Live web: thiếu AudioWorklet thì không xin quyền micro', async (t) => {
  const getUserMedia = t.mock.fn(async () => ({ getTracks: () => [] }));
  class AudioContext {
    async resume() {}
    async close() {}
  }
  for (const [name, value] of Object.entries({ AudioContext, navigator: { mediaDevices: { getUserMedia } }, isSecureContext: true })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const audio = createLiveWebAudio({ microphone() {}, level() {}, speaking() {}, issue() {} });
  try {
    await assert.rejects(audio.start());
    assert.equal(getUserMedia.mock.callCount(), 0);
  } finally {
    audio.close();
  }
});

test('Live web: khi khởi tạo âm thanh lỗi, micro cấp trước hoặc sau khi đóng đều được dừng', async (t) => {
  let grant: () => void;
  let stops = 0;
  const mediaDevices = {
    getUserMedia: () => new Promise(resolve => {
      grant = () => resolve({ getTracks: () => [{ stop: () => stops++ }] });
    }),
  };
  class AudioContext {
    audioWorklet = { addModule: async () => {} };
    async resume() { throw new Error('resume failed'); }
    async close() {}
  }
  for (const [name, value] of Object.entries({ AudioContext, navigator: { mediaDevices }, isSecureContext: true })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  for (const late of [false, true]) {
    stops = 0;
    const audio = createLiveWebAudio({ microphone() {}, level() {}, speaking() {}, issue() {} });
    const starting = audio.start();
    if (!late) grant!();
    await assert.rejects(starting, /resume failed/);
    audio.close();
    if (late) grant!();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stops, 1);
  }
});

test('Phiên Live: lỗi provider báo rõ và dọn micro; microphone không gửi sau khi đóng', () => {
  const { session, state, FakeSocket, mic, audioCalls } = sessionFixture();
  session.start();
  const socket = FakeSocket.instances[0];
  socket.open();
  socket.message({ type: 'error', code: 'LIVE_PROVIDER_AUTH', message: 'Key Gemini chưa được dùng cho Live.' });
  assert.equal(state.phase, 'idle');
  assert.equal(state.error, 'Key Gemini chưa được dùng cho Live.');
  assert.ok(audioCalls.includes('close'));
  const sent = socket.sent.length;
  mic().microphone(new Uint8Array([1, 0]), 16000);
  assert.equal(socket.sent.length, sent);
});

test('Bản thu hoàn thành sau khi kết thúc Live được đưa xuống trình phát một lần qua lịch sử', () => {
  const recordings = new LiveRecordings();
  const item = { jobId: 'track', text: 'Xin chào', lang: 'vi-VN', voice: 'Kore', voiceName: 'Kore', provider: 'gemini' };
  assert.equal(recordings.accept({ ...item, status: 'accepted' })?.message, 'Đang tạo bản thu…');
  const done = { ...item, status: 'DONE' as const, audioUrl: 'https://audio.test/track.mp3', createdAt: '2026-12-21T00:00:00Z', charCount: 8 };
  assert.equal(recordings.recover([done])?.jobId, 'track');
  assert.equal(recordings.accept(done), undefined);
  assert.equal(recordings.accept({ ...item, status: 'accepted', message: 'Đang xử lý' }), undefined);
  assert.equal(recordings.recover([done]), undefined);
});

test('Quả cầu Live: trạng thái nghe giữ qua khoảng ngắt ngắn và tắt ngay khi tắt micro', () => {
  const gate = new HearingGate();
  assert.equal(gate.push(0.005, 0), false);
  assert.equal(gate.push(0.05, 100), true);
  assert.equal(gate.push(0.005, 400), false);
  assert.equal(gate.hearing, true);
  assert.equal(gate.push(0.005, 900), true);
  assert.equal(gate.hearing, false);
  gate.push(0.05, 1000);
  assert.equal(gate.push(0, 1010), true);
  assert.equal(gate.hearing, false);
});

test('Quả cầu Live: âm lượng trả lời bám theo vị trí phát', () => {
  const levels = levelTrack(24000, index => index < 12000 ? 0 : 0.5, 24000);
  assert.equal(levelAt(levels, 0.2), 0);
  assert.ok(Math.abs(levelAt(levels, 0.8) - 0.5) < 1e-6);
  assert.equal(levelAt(levels, -1), 0);
  assert.equal(levelAt(levels, 5), 0);
});

test('Quả cầu Live: giảm chuyển động vẽ một lần mỗi trạng thái, tạm dừng và hủy ngừng vẽ', () => {
  const frames = new Map<number, (now: number) => void>();
  let id = 0, draws = 0;
  const names = ['requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const original = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, names[0], { configurable: true, value: (run: (now: number) => void) => { frames.set(++id, run); return id; } });
  Object.defineProperty(globalThis, names[1], { configurable: true, value: (key: number) => frames.delete(key) });
  const gl = new Proxy({}, { get: (_, key) => key === 'drawArrays' ? () => { draws++; } : () => ({}) }) as unknown as WebGLRenderingContext;
  const step = () => { const [key, run] = [...frames][0]; frames.delete(key); run(16 * key); };
  try {
    const orb = createLiveOrb(gl, { ...IDLE_ORB, still: true }, () => 0);
    assert.deepEqual([draws, frames.size], [1, 0]);
    orb.update({ ...IDLE_ORB, still: true, live: true });
    assert.deepEqual([draws, frames.size], [2, 0]);
    orb.update({ ...IDLE_ORB, live: true });
    step();
    assert.deepEqual([draws, frames.size], [3, 1]);
    orb.update({ ...IDLE_ORB, live: true, paused: true });
    assert.equal(frames.size, 0);
    orb.update({ ...IDLE_ORB, live: true });
    assert.equal(frames.size, 1);
    orb.dispose();
    assert.equal(frames.size, 0);
  } finally {
    names.forEach((name, i) => original[i] ? Object.defineProperty(globalThis, name, original[i]!) : Reflect.deleteProperty(globalThis, name));
  }
});
