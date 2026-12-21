import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { environment, settle } from './environment.mjs';

test('Chi tiết giọng của lượt đã lưu gọn theo từng thuộc tính và lỗi cảm xúc có cách xử lý rõ', async () => {
  const env = await environment();
  try {
    const { default: Progress } = await env.load('components/StoryRunProgress.tsx');
    const plan = { planId: 'one', provider: 'azure', voice: 'Nanami', language: 'ja-JP',
      style: 'auto', styleIntensity: 1.3, speed: 1.1, total: 1, totalChars: 1462, createdAt: '2026-11-14' };
    let retried = 0;
    await act(async () => {
      env.root.render(React.createElement(Progress, { plan, plans: [plan, { ...plan, planId: 'two' }],
        progress: { status: 'NEEDS_ATTENTION', done: 0, total: 1, failed: 1, uncertain: 0,
          percentComplete: 0, items: [{ segmentId: 's', index: 0, status: 'FAILED',
            errorCode: 'EMOTION_UNAVAILABLE', retryable: false }] },
        voiceLabel: 'Nanami', onRetry: () => { retried++; } }));
      await settle();
    });
    assert.match(env.mount.textContent, /Chưa nhận diện được cảm xúc bằng Gemini/);
    assert.match(env.mount.textContent, /rồi tạo lần mới/);
    const details = env.mount.querySelector('.story-plan-details');
    assert.equal(details.open, false);
    assert.equal(details.querySelector('summary').textContent.trim(), 'Chi tiết');
    assert.deepEqual([...details.querySelectorAll('dd')].map(item => item.textContent),
      ['Tiếng Nhật', '1.1×', 'Tự động', '1.3×', 'Bản gốc']);
    assert.equal(env.mount.querySelector('[aria-label="Chọn lần tạo audio"]').getAttribute('role'), 'combobox');
    assert.equal(env.mount.querySelector('progress').value, 0);
    assert.equal([...env.mount.querySelectorAll('button')].some(button => /Thử lại đoạn/.test(button.textContent)), false);
    assert.equal(retried, 0);
  } finally { await act(async () => env.root.unmount()); await env.close(); }
});

test('Audio Truyện xác nhận trước khi tạo lại cả chương bằng sắc thái Tự nhiên', async () => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { storyBatchApi } = await env.load('lib/story-batch-api.ts');
  const { default: StoryAudio } = await env.load('views/StoryAudio.tsx');
  const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
  const chapter = { projectId: 'project', chapterId: 'chapter', sourceLang: 'vi-VN',
    revision: 2, segmentCount: 2, textLength: 2000 };
  const old = { planId: 'old', sourceChapterRevision: 2, provider: 'azure', voice: 'Nanami',
    speed: 1.1, style: 'auto', styleIntensity: 1.3, language: 'ja-JP', textSource: 'approved_translation',
    translationRevision: 'approved', translateTo: null, total: 2, totalChars: 2000, createdAt: '2026-11-14' };
  const failed = { planId: 'old', status: 'NEEDS_ATTENTION', total: 2, done: 1, failed: 1, uncertain: 0,
    queued: 0, claimed: 0, submitted: 0, processing: 0, blockedQuota: 0,
    percentComplete: 50, quotaRemainingEstimate: 30000, items: [
      { segmentId: 'failed-segment', index: 1, status: 'FAILED', errorCode: 'EMOTION_UNAVAILABLE', retryable: false },
    ] };
  const draft = { ...failed, planId: 'new', status: 'DRAFT', queued: 2, done: 0, failed: 0, items: [] };
  const neutral = { ...old, planId: 'new', style: 'neutral', styleIntensity: 1 };
  let approved = false, translationRevision = 'changed', newStatus = 'DRAFT';
  const creates = [], starts = [];
  api.voices = async () => [
    { provider: 'azure', lang: 'vi-VN', voices: [{ id: 'HoaiMy', name: 'Hoài My' }] },
    { provider: 'azure', lang: 'ja-JP', voices: [{ id: 'Nanami', name: 'Nanami' }] },
  ];
  storyBatchApi.plans = async () => ({ items: starts.length ? [old, neutral] : [old], quotaRemainingEstimate: 30000 });
  storyBatchApi.chapterAudio = async () => ({ status: 'NOT_STARTED' });
  storyBatchApi.progress = async (_chapter, id) => id === 'old' ? failed : { ...draft, status: newStatus };
  storyBatchApi.create = async (_chapter, input) => { creates.push(input); return { ...neutral, translationRevision }; };
  storyBatchApi.start = async (_chapter, id) => { starts.push(id); return { ...draft, status: 'RUNNING' }; };
  storyBatchApi.retry = async () => { assert.fail('Không được gửi lại đoạn lỗi vĩnh viễn'); };
  env.win.confirm = text => { assert.match(text, /cả chương \(2 đoạn\).*1 đoạn đã xong/); return approved; };
  const button = label => [...env.mount.querySelectorAll('button')].find(item => item.textContent === label);
  const click = async label => act(async () => { button(label).click(); await settle(); });
  try {
    await act(async () => {
      env.root.render(React.createElement(StoryPlaybackContext.Provider,
        { value: { currentId: null, playing: false } }, React.createElement(StoryAudio,
          { chapter, targetLang: 'ja-JP', approvedRevision: 'approved', dirty: false })));
      await settle();
    });
    assert.equal(env.mount.querySelector('.story-plan-identity strong').textContent, 'Nanami');
    await click('Thử lại với giọng tự nhiên');
    assert.deepEqual(creates, []);
    assert.deepEqual(starts, []);
    approved = true;
    await click('Thử lại với giọng tự nhiên');
    assert.deepEqual(starts, []);
    assert.match(env.mount.querySelector('[role="alert"]').textContent, /bản dịch đã thay đổi/);
    translationRevision = 'approved';
    await click('Thử lại với giọng tự nhiên');
    assert.deepEqual(creates[1], { provider: 'azure', voice: 'Nanami', speed: 1.1, style: 'neutral', styleIntensity: 1,
      textSource: 'approved_translation', translateTo: null });
    assert.deepEqual(starts, ['new']);

    newStatus = 'COMPLETED';
    await act(async () => { env.root.render(null); await settle(); });
    await act(async () => {
      env.root.render(React.createElement(StoryPlaybackContext.Provider,
        { value: { currentId: null, playing: false } }, React.createElement(StoryAudio,
          { chapter, targetLang: 'ja-JP', approvedRevision: 'approved', dirty: false })));
      await settle();
    });
    await click('Thử lại với giọng tự nhiên');
    assert.deepEqual(starts, ['new']);
    assert.equal(creates.length, 3);
  } finally { await act(async () => env.root.unmount()); await env.close(); }
});

test('Tiến độ chương phản ánh checkpoint, không tự nhảy lên khi chỉ chờ provider', async () => {
  const env = await environment();
  try {
    const { confirmedProgress } = await env.load('components/StoryRunProgress.tsx');
    for (const value of [0, 12.5, 40, 99, 100]) assert.equal(confirmedProgress(value), value);
    assert.equal(confirmedProgress(150), 100);
    for (const value of [-1, NaN, Infinity]) assert.equal(confirmedProgress(value), 0);
  } finally { await env.close(); }
});

test('Audio Truyện duyệt kế hoạch, start một lần và mở lại tiến độ từ backend', async () => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { storyBatchApi } = await env.load('lib/story-batch-api.ts');
  const { default: StoryAudioView } = await env.load('views/StoryAudio.tsx');
  const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
  const played = [];
  const StoryAudio = props => React.createElement(StoryPlaybackContext.Provider,
    { value: { currentId: null, playing: false, play: async queue => { played.push(queue); } } }, React.createElement(StoryAudioView, props));
  const chapter = { projectId: 'a'.repeat(32), chapterId: 'b'.repeat(32), sourceLang: 'vi-VN',
    revision: 2, segmentCount: 2, textLength: 2000 };
  const plan = { planId: 'c'.repeat(32), projectId: chapter.projectId, chapterId: chapter.chapterId,
    sourceChapterRevision: 2, provider: 'azure', voice: 'HoaiMy', speed: 0.9,
    style: 'neutral', styleIntensity: 1, total: 2, totalChars: 2000, createdAt: '2026-11-14' };
  const draft = { planId: plan.planId, status: 'DRAFT', total: 2, totalChars: 2000,
    quotaRemainingEstimate: 30000, queued: 2, claimed: 0, submitted: 0, processing: 0,
    done: 0, failed: 0, blockedQuota: 0, uncertain: 0, percentComplete: 0,
    items: [], nextCursor: null };
  const finished = { ...draft, status: 'DONE', queued: 0, done: 2, percentComplete: 100,
    items: [{ segmentId: 'd'.repeat(32), index: 0, status: 'DONE', jobId: 'job-one',
      audioUrl: 'https://audio.test/one.mp3' }] };
  let created = false, started = 0, latestPlan = plan;
  api.voices = async () => [{ provider: 'azure', lang: 'vi-VN', voices: [
    { id: 'HoaiMy', name: 'Hoài My', styles: ['cheerful'], styleIntensityRange: [0.1, 2] }] }];
  storyBatchApi.plans = async () => ({ items: created ? [latestPlan] : [], nextCursor: null,
    quotaRemainingEstimate: 30000 });
  storyBatchApi.chapterAudio = async () => ({ status: 'NOT_STARTED' });
  storyBatchApi.create = async (_chapter, input) => {
    assert.equal(input.voice, 'HoaiMy');
    assert.equal(input.style, 'cheerful');
    assert.equal(input.styleIntensity, 1.5);
    latestPlan = { ...plan, ...input }; created = true; return latestPlan;
  };
  storyBatchApi.progress = async () => started ? finished : draft;
  storyBatchApi.start = async () => { started++; return finished; };
  env.win.confirm = () => true;
  const render = () => React.createElement(StoryAudio, { chapter, targetLang: 'vi-VN', dirty: false });
  const button = label => [...env.mount.querySelectorAll('button')].find(item => item.textContent === label);
  try {
    await act(async () => { env.root.render(render()); await settle(); });
    assert.match(env.mount.textContent, /30\.000/);
    await act(async () => {
      const style = [...env.mount.querySelectorAll('select')].find(item => item.querySelector('option[value="cheerful"]'));
      style.value = 'cheerful'; style.dispatchEvent(new env.win.Event('change', { bubbles: true }));
      await settle();
    });
    await act(async () => {
      const intensity = env.mount.querySelector('input[type="range"]');
      Object.getOwnPropertyDescriptor(env.win.HTMLInputElement.prototype, 'value').set.call(intensity, '1.5');
      intensity.dispatchEvent(new env.win.Event('input', { bubbles: true }));
      await settle();
    });
    await act(async () => { button('Tạo giọng kể').click(); await settle(); });
    assert.match(env.mount.textContent, /2 đoạn · 2\.000 ký tự/);
    assert.equal(started, 1);
    assert.equal(button('Tạo giọng kể').disabled, true);
    assert.equal(env.mount.querySelectorAll('audio').length, 0, 'Chương không tạo trình phát riêng');
    await act(async () => { env.mount.querySelector('[aria-label="Nghe đoạn 1"]').click(); await settle(); });
    assert.equal(played[0][0].jobId, 'job-one');
    await act(async () => { env.root.render(null); await settle(); });
    await act(async () => { env.root.render(render()); await settle(); });
    assert.match(env.mount.textContent, /2\/2 đoạn hoàn tất/);
    assert.equal(started, 1);
  } finally { await act(async () => { env.root.unmount(); }); await env.close(); }
});

test('Audio Truyện báo rõ quota Gemini, cho thử lại chủ động và giữ lỗi khác sau reload', async () => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { storyBatchApi } = await env.load('lib/story-batch-api.ts');
  const { default: StoryAudioView } = await env.load('views/StoryAudio.tsx');
  const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
  const played = [];
  const StoryAudio = props => React.createElement(StoryPlaybackContext.Provider,
    { value: { currentId: null, playing: false, play: async queue => { played.push(queue); } } }, React.createElement(StoryAudioView, props));
  const chapter = { projectId: 'a'.repeat(32), chapterId: 'b'.repeat(32), sourceLang: 'vi-VN',
    revision: 2, segmentCount: 4, textLength: 4000 };
  const plan = { planId: 'c'.repeat(32), sourceChapterRevision: 2, translateTo: null,
    total: 4, totalChars: 4000, provider: 'azure',
    voice: 'HoaiMy', speed: 0.9, style: 'neutral', styleIntensity: 1, createdAt: '2026-11-14' };
  api.voices = async () => [{ provider: 'azure', lang: 'vi-VN', voices: [{ id: 'HoaiMy' }] }];
  storyBatchApi.plans = async () => ({ items: [plan], quotaRemainingEstimate: 0 });
  storyBatchApi.chapterAudio = async () => ({ status: 'NOT_STARTED' });
  storyBatchApi.progress = async () => ({ planId: plan.planId, status: 'BLOCKED_QUOTA', total: 4,
    totalChars: 4000, quotaRemainingEstimate: 0, done: 1, processing: 0, queued: 0,
    failed: 1, blockedQuota: 1, uncertain: 1, items: [
      { segmentId: 'd'.repeat(32), index: 0, status: 'FAILED', errorCode: 'GEMINI_TTS_QUOTA', retryable: true },
    ], nextCursor: null });
  try {
    await act(async () => { env.root.render(React.createElement(StoryAudio,
      { chapter, targetLang: 'vi-VN', dirty: false })); await settle(); });
    assert.match(env.mount.textContent, /1Giới hạn/);
    assert.match(env.mount.textContent, /1Lỗi/);
    assert.match(env.mount.textContent, /1Chưa rõ/);
    assert.match(env.mount.textContent, /Gemini đang giới hạn lượt hoặc hết quota/);
    assert.equal([...env.mount.querySelectorAll('button')].find(item => item.textContent === 'Thử lại đoạn này').disabled, true);
    assert.equal([...env.mount.querySelectorAll('button')].find(item => item.textContent === 'Tạo giọng kể').disabled, true);
  } finally { await act(async () => { env.root.unmount(); }); await env.close(); }
});

test('Audio Truyện gửi Pause, Resume và Retry từng đoạn tới backend', async () => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { storyBatchApi } = await env.load('lib/story-batch-api.ts');
  const { default: StoryAudioView } = await env.load('views/StoryAudio.tsx');
  const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
  const played = [];
  const StoryAudio = props => React.createElement(StoryPlaybackContext.Provider,
    { value: { currentId: null, playing: false, play: async queue => { played.push(queue); } } }, React.createElement(StoryAudioView, props));
  const chapter = { projectId: 'a'.repeat(32), chapterId: 'b'.repeat(32), sourceLang: 'vi-VN',
    chapterNumber: 4, revision: 2, segmentCount: 1, textLength: 20 };
  const plan = { planId: 'c'.repeat(32), sourceChapterRevision: 2, provider: 'azure', voice: 'HoaiMy',
    speed: 0.9, style: 'neutral', styleIntensity: 1, total: 1, totalChars: 20, createdAt: '2026-11-14' };
  const segmentId = 'd'.repeat(32);
  const makeProgress = (status, changes = {}) => ({ planId: plan.planId, status, total: 1, totalChars: 20,
    quotaRemainingEstimate: 1000, queued: status === 'RUNNING' ? 1 : 0, claimed: 0, submitted: 0, processing: 0,
    done: 0, failed: 0, blockedQuota: 0, uncertain: 0, maxAttempts: 3, percentComplete: 0,
    items: [], nextCursor: null, ...changes });
  let current = makeProgress('RUNNING');
  const calls = [];
  api.voices = async () => [{ provider: 'azure', lang: 'vi-VN', voices: [{ id: 'HoaiMy' }] }];
  storyBatchApi.plans = async () => ({ items: [plan], quotaRemainingEstimate: 1000 });
  storyBatchApi.chapterAudio = async () => ({ status: 'NOT_STARTED' });
  storyBatchApi.progress = async () => current;
  storyBatchApi.pause = async () => { calls.push('pause'); current = makeProgress('PAUSED', { desiredState: 'PAUSED', queued: 1 }); return current; };
  storyBatchApi.resume = async () => {
    calls.push('resume');
    current = makeProgress('NEEDS_ATTENTION', { failed: 1, items: [{ segmentId, index: 0, status: 'FAILED',
      attemptCount: 1, retryable: true, nextRetryAt: 0 }] });
    return current;
  };
  storyBatchApi.retry = async (_chapter, _planId, id) => {
    calls.push(`retry:${id}`);
    current = makeProgress('RUNNING', { submitted: 1, queued: 0,
      items: [{ segmentId: id, index: 0, status: 'SUBMITTED', attemptCount: 2 }] });
    return current;
  };
  const click = async label => {
    const button = [...env.mount.querySelectorAll('button')].find(item => item.textContent.trim() === label);
    assert.ok(button, `missing button: ${label}`);
    await act(async () => { button.click(); await settle(); });
  };
  try {
    await act(async () => { env.root.render(React.createElement(StoryAudio, { chapter, targetLang: 'vi-VN', dirty: false })); await settle(); });
    await click('Tạm dừng');
    await click('Tiếp tục');
    await click('Thử lại đoạn này');
    assert.deepEqual(calls, ['pause', 'resume', `retry:${segmentId}`]);
  } finally { await act(async () => { env.root.unmount(); }); await env.close(); }
});

test('Audio Truyện chọn bản gốc để dịch hoặc bản dịch đã duyệt để đọc ngay', async () => {
  const env = await environment();
  const { api } = await env.load('lib/api.ts');
  const { storyBatchApi } = await env.load('lib/story-batch-api.ts');
  const { default: StoryAudioView } = await env.load('views/StoryAudio.tsx');
  const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
  const played = [];
  const StoryAudio = props => React.createElement(StoryPlaybackContext.Provider,
    { value: { currentId: null, playing: false, play: async queue => { played.push(queue); } } }, React.createElement(StoryAudioView, props));
  const chapter = { projectId: 'a'.repeat(32), chapterId: 'b'.repeat(32), sourceLang: 'cmn-CN',
    revision: 2, segmentCount: 1, textLength: 100 };
  api.voices = async () => [
    { provider: 'azure', lang: 'cmn-CN', voices: [{ id: 'ChineseVoice' }] },
    { provider: 'azure', lang: 'vi-VN', voices: [
      { id: 'VietnameseVoice', name: 'Hoài My', styles: [] },
      { id: 'ExpressiveVoice', name: 'Giọng biểu cảm', styles: ['cheerful'] }] },
  ];
  storyBatchApi.plans = async () => ({ items: [], quotaRemainingEstimate: 30000 });
  const inputs = [];
  storyBatchApi.create = async (_chapter, value) => { inputs.push(value); return { planId: 'c'.repeat(32),
    sourceChapterRevision: chapter.revision, translateTo: value.translateTo, language: value.translateTo || 'vi-VN',
    provider: 'azure', voice: value.voice, speed: value.speed, style: 'neutral', styleIntensity: 1,
    total: 1, totalChars: 100, createdAt: '2026-11-14' }; };
  storyBatchApi.progress = async () => ({ status: 'DRAFT', total: 1, totalChars: 100, quotaRemainingEstimate: 30000, done: 0, items: [] });
  storyBatchApi.start = async () => ({ status: 'RUNNING', total: 1, totalChars: 100,
    quotaRemainingEstimate: 30000, done: 0, items: [] });
  env.win.confirm = () => false;
  const generate = () => [...env.mount.querySelectorAll('button')].find(item => item.textContent === 'Tạo giọng kể');
  try {
    await act(async () => { env.root.render(React.createElement(StoryAudio,
      { chapter, targetLang: 'vi-VN', approvedRevision: 'approved', dirty: false })); await settle(); });
    assert.equal(env.mount.querySelector('[aria-label="Ngôn ngữ đọc"]').value, 'cmn-CN');
    await act(async () => { const select = env.mount.querySelector('[aria-label="Ngôn ngữ đọc"]');
      select.value = 'vi-VN'; select.dispatchEvent(new env.win.Event('change', { bubbles: true })); await settle(); });
    assert.match(env.mount.textContent, /Tiếng Trung giản thể → Tiếng Việt/);
    await act(async () => { generate().click(); await settle(); });
    assert.equal(inputs[0].voice, 'ExpressiveVoice');
    assert.equal(inputs[0].translateTo, 'vi-VN');
    assert.equal(inputs[0].textSource, 'original');
    const approved = env.mount.querySelector('button[aria-label="Bản dịch đã duyệt"]');
    await act(async () => { approved.click(); await settle(); });
    assert.equal(approved.getAttribute('aria-pressed'), 'true');
    assert.equal(inputs.length, 1);
    assert.equal(env.mount.querySelector('[aria-label="Ngôn ngữ đọc"]'), null);
    await act(async () => { generate().click(); await settle(); });
    assert.equal(inputs[1].voice, 'ExpressiveVoice');
    assert.equal(inputs[1].translateTo, null);
    assert.equal(inputs[1].textSource, 'approved_translation');
  } finally { await act(async () => env.root.unmount()); await env.close(); }
});
