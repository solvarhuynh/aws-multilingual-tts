import assert from 'node:assert/strict';
import test from 'node:test';
import { voicePreview } from '../../shared/voice-preview';

const choice = { provider: 'polly', lang: 'en-US', voice: 'Joanna' };
const done = { status: 'DONE', jobId: 'test', audioUrl: 'audio' };

test('Nghe thử đúng nguồn, không tự dịch hoặc phát khi đã hủy', async () => {
  const controller = new AbortController();
  let calls = 0;
  const api = {
    async synthesize(input: { provider?: string; voice: string; lang: string } & { text: string; translateTo: null }) {
      calls++;
      assert.deepEqual(input, { ...choice, text: input.text, speed: 1, translateTo: null });
      assert.match(input.text, /hello|welcome/i);
      return done;
    },
    async job() { throw new Error('Đã xong'); },
  };
  assert.equal((await voicePreview(api, choice, controller.signal))?.audioUrl, done.audioUrl);
  controller.abort();
  assert.equal(await voicePreview(api, choice, controller.signal), undefined);
  assert.equal(calls, 1);
});

test('Không coi HTTP 200 thiếu âm thanh là bản nghe thử thành công', async () => {
  const api = { async synthesize() { return { ...done, audioUrl: null }; }, async job() { throw new Error(); } };
  await assert.rejects(voicePreview(api, choice, new AbortController().signal), /nghe thử/);
});
