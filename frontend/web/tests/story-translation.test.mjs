import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { environment, settle } from './environment.mjs';

test('bản dịch chưa duyệt được coi là trạng thái rỗng; lỗi máy chủ vẫn được báo', async () => {
  const env = await environment();
  try {
    const { storyTranslationApi } = await env.load('lib/story-translation-api.ts');
    const chapter = { projectId: 'a'.repeat(32), chapterId: 'b'.repeat(32) };
    globalThis.fetch = async () => ({ ok: false, status: 404,
      json: async () => ({ error: { code: 'TRANSLATION_NOT_APPROVED', message: 'Chưa duyệt.' } }) });
    assert.equal(await storyTranslationApi.approvedOrNull(chapter), null);
    globalThis.fetch = async () => ({ ok: false, status: 503,
      json: async () => ({ error: { code: 'STORAGE_UNAVAILABLE', message: 'S3 đang lỗi.' } }) });
    await assert.rejects(storyTranslationApi.approvedOrNull(chapter), /S3 đang lỗi/);
  } finally { await env.close(); }
});

test('Dịch một lần, lưu bản chỉnh và giữ bản dịch khi đổi tab', async () => {
  const env = await environment();
  try {
    const { storyTranslationApi: api, storyApi, storyBatchApi } = await env.load('lib/story-api.ts');
    const { api: voiceApi } = await env.load('lib/api.ts');
    const { default: View } = await env.load('views/StoryChapterEditor.tsx');
    const { StoryPlaybackContext } = await env.load('hooks/StoryPlayback.tsx');
    const chapter = { chapterId: 'b'.repeat(32), projectId: 'a'.repeat(32), revision: 1, sourceLang: 'en-US',
      contentRevision: 'r1', chapterNumber: 1, title: 'Mở đầu', textLength: 14, segmentCount: 1 };
    const saved = { version: 1, revision: 'd'.repeat(32), sourceContentRevision: 'r1', sourceLang: 'en-US',
      targetLang: 'vi-VN', segmentCount: 2, textLength: 20 };
    let manifest = null, segmentLoads = 0, progressLoads = 0, attempts = 0;
    api.approvedOrNull = async () => manifest;
    api.plans = async () => assert.fail('Không đọc danh sách kế hoạch khi mở tab.');
    api.create = async () => ({ planId: 'c'.repeat(32) });
    api.progress = async () => { progressLoads++; return { status: 'DRAFT', total: 2, counts: { DONE: 0 } }; };
    api.action = async (_chapter, _plan, action) => action === 'start'
      ? { status: 'RUNNING', total: 2, counts: { DONE: 1 } }
      : { status: 'READY_FOR_REVIEW', total: 2, counts: { DONE: 2 } };
    api.approve = async (_chapter, _plan, version) => {
      assert.equal(version, 0);
      return manifest = saved;
    };
    api.approvedSegment = async (_chapter, index, revision) => {
      assert.equal(revision, manifest.revision);
      segmentLoads++;
      return { index, text: index === 0 ? 'Bản dịch đầu' : 'Bản dịch sau' };
    };
    api.saveApprovedSegment = async (_chapter, index, current, text) => {
      assert.equal(index, 1);
      assert.equal(current.version, 1);
      assert.equal(text, 'Bản chỉnh riêng');
      if (++attempts === 1) throw new Error('Mất mạng mẫu.');
      return manifest = { ...saved, version: 2, revision: 'e'.repeat(32) };
    };
    storyApi.source = async () => assert.fail('Chỉ tải bản gốc khi vào tab Nội dung.');
    storyBatchApi.plans = async () => ({ items: [], quotaRemainingEstimate: 30000 });
    voiceApi.voices = async () => [];
    const button = (label, parent = env.mount) => [...parent.querySelectorAll('button')].find(item => item.textContent.trim() === label);
    const click = async element => act(async () => { assert.ok(element); element.click(); await settle(); });
    const field = () => env.mount.querySelector('textarea[aria-label="Nội dung bản dịch"]');
    await act(async () => {
      env.root.render(React.createElement(StoryPlaybackContext.Provider,
        { value: { currentId: null, playing: false } },
        React.createElement(View, { chapter, projectLang: 'en-US', targetLang: 'vi-VN' })));
      await settle();
    });
    const tabs = env.mount.querySelector('.story-editor-tabs');
    await click(button('Bản dịch', tabs));
    assert.equal(progressLoads, 0);
    await click(button('Dịch'));
    assert.equal(field().value, 'Bản dịch đầu');
    await click(button('Sau'));
    assert.equal(field().value, 'Bản dịch sau');
    await act(async () => {
      Object.getOwnPropertyDescriptor(env.win.HTMLTextAreaElement.prototype, 'value').set.call(field(), 'Bản chỉnh riêng');
      field().dispatchEvent(new env.win.Event('input', { bubbles: true })); await settle();
    });
    assert.equal(button('Trước').disabled, true);
    assert.equal(button('Nghe & tạo giọng', tabs).disabled, true);
    await click(button('Lưu bản chỉnh'));
    assert.match(env.mount.querySelector('[role="alert"]').textContent, /Mất mạng mẫu/);
    assert.equal(field().value, 'Bản chỉnh riêng');
    await click(button('Lưu bản chỉnh'));
    await click(button('Nghe & tạo giọng', tabs));
    assert.ok(button('Bản dịch', env.mount.querySelector('.story-audio-source')));
    await click(button('Bản dịch', tabs));
    assert.equal(field().value, 'Bản chỉnh riêng');
    assert.equal(segmentLoads, 2);
    assert.equal(progressLoads, 1);
  } finally { await act(async () => env.root.unmount()); await env.close(); }
});
