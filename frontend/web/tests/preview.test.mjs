import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { environment, settle } from './environment.mjs';

test('Nghe thử dùng đúng mẫu công khai, không yêu cầu tạo TTS', async suite => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { default: App } = await env.load('App.tsx');
  api.voices = async () => [
    { provider: 'azure', lang: 'vi-VN', engine: null, voices: [{ id: 'vi-VN-HoaiMyNeural', gender: 'F' }] },
    { provider: 'gemini', lang: 'vi-VN', engine: null, voices: [{ id: 'Kore', gender: 'N' }, { id: 'Puck', gender: 'N' }] },
    { provider: 'polly', lang: 'en-US', engine: 'standard', voices: [{ id: 'Joanna', gender: 'F' }] },
  ];
  api.history = async () => ({ items: [], nextCursor: null });
  api.stats = async () => ({ totalJobs: 0, totalChars: 0, byLang: {}, cacheHits: 0 });
  let submissions = 0;
  api.synthesize = async () => { submissions++; throw new Error('Không tạo job khi nghe thử'); };
  const originalAudio = globalThis.Audio;
  const clips = [];
  let rejectPlayback = false;
  globalThis.Audio = class {
    constructor(url) { this.url = url; this.currentTime = 0; clips.push(this); }
    async play() { if (rejectPlayback) throw new Error('Không tải được mẫu'); this.started = true; }
    pause() { this.stopped = true; }
    removeAttribute() {}
    load() {}
  };
  async function click(element) {
    assert.ok(element);
    await act(async () => { element.click(); await settle(); });
  }
  async function mount(provider) {
    await act(() => env.root.render(null));
    localStorage.setItem('voxa.voice-provider.v1', JSON.stringify(provider));
    location.hash = '#voices';
    await act(async () => { env.root.render(React.createElement(App)); await settle(); });
  }
  try {
    await suite.test('Azure đọc clip Microsoft dù CloudFront chưa có MP3', async () => {
      await mount('azure');
      await click(env.mount.querySelector('[aria-label="Nghe thử giọng vi-VN-HoaiMyNeural"]'));
      assert.equal(clips.at(-1).url, 'https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/vi-VN-HoaiMy-General-Audio.wav');
      assert.equal(clips.at(-1).started, true);
      assert.equal(clips.at(-1).volume, 0.8);
    });
    await suite.test('Gemini Kore đọc WAV Google, hiển thị đúng ngôn ngữ câu mẫu', async () => {
      await mount('gemini');
      assert.match(env.mount.querySelector('.voice-preview-note').textContent, /tiếng Anh/);
      await click(env.mount.querySelector('[aria-label="Nghe thử giọng Kore"]'));
      assert.equal(clips.at(-1).url, 'https://www.gstatic.com/aistudio/voices/samples/Kore.wav');
      assert.equal(clips.at(-1).started, true);
    });
    await suite.test('Đổi giọng hủy mẫu cũ và bỏ qua lỗi đến muộn', async () => {
      const previous = clips.at(-1), staleError = previous.onerror;
      await click(env.mount.querySelector('[aria-label="Nghe thử giọng Puck"]'));
      assert.equal(previous.stopped, true);
      assert.equal(previous.onerror, null);
      await act(() => staleError());
      assert.equal(env.mount.querySelector('[aria-label="Dừng nghe thử giọng Puck"]').getAttribute('aria-pressed'), 'true');
      assert.equal(clips.at(-1).url, 'https://www.gstatic.com/aistudio/voices/samples/Puck.wav');
      assert.equal(env.mount.querySelector('.toast'), null);
    });
    await suite.test('Mẫu dài dừng ở 8 giây theo thời gian audio, không báo lỗi', async () => {
      const clip = clips.at(-1);
      await act(() => { clip.currentTime = 8; clip.ontimeupdate(); });
      assert.equal(clip.stopped, true);
      assert.equal(clip.ontimeupdate, null);
      assert.ok(env.mount.querySelector('[aria-label="Nghe thử giọng Puck"]'));
      assert.equal(env.mount.querySelector('.toast'), null);
    });
    await suite.test('Polly tiếp tục dùng MP3 đã xuất bản trên CloudFront', async () => {
      await mount('polly');
      await click(env.mount.querySelector('[aria-label="Nghe thử giọng Joanna"]'));
      assert.equal(clips.at(-1).url, 'https://tts.test/voice-samples/v1/polly/en-US/Joanna.mp3');
      await click(env.mount.querySelector('.sidebar a[href="#help"]'));
      assert.equal(clips.at(-1).stopped, true);
    });
    await suite.test('Mất kết nối mẫu báo lỗi, không chuyển sang tạo job hoặc giọng khác', async () => {
      await mount('gemini');
      rejectPlayback = true;
      await click(env.mount.querySelector('[aria-label="Nghe thử giọng Kore"]'));
      assert.match(env.mount.querySelector('.toast').textContent, /không tải được mẫu/);
      assert.equal(clips.at(-1).stopped, true);
      assert.ok(env.mount.querySelector('[aria-label="Nghe thử giọng Kore"]'));
      assert.equal(submissions, 0);
    });
  } finally {
    await act(() => env.root.unmount());
    globalThis.Audio = originalAudio;
    await env.close();
  }
});
