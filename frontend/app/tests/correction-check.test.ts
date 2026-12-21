import assert from 'node:assert/strict';
import test from 'node:test';
import { CORRECTION_WAIT_MS, skippableCorrection } from '../../shared/correction-check';

test('Chấp nhận kết quả sau giới hạn 6,5 giây cũ', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let release!: (value: string) => void;
  const waiting = skippableCorrection<string>(() => new Promise(resolve => { release = resolve; }));
  context.mock.timers.tick(8_500);
  assert.ok(CORRECTION_WAIT_MS > 8_500);
  assert.equal(waiting.timedOut, false);
  release('đề xuất hợp lệ');
  assert.equal(await waiting.result, 'đề xuất hợp lệ');
});

test('Bỏ kiểm tra đang chờ hủy request và bỏ phản hồi đến muộn', async () => {
  let release!: (value: string) => void;
  let signal!: AbortSignal;
  const waiting = skippableCorrection<string>(current => {
    signal = current;
    return new Promise(resolve => { release = resolve; });
  });
  waiting.skip();
  assert.equal(await waiting.result, null);
  assert.equal(signal.aborted, true);
  release('đề xuất đến muộn');
  assert.equal(await waiting.result, null);
});

test('Hết thời gian chờ hủy request và bỏ kết quả trả về sau hạn', async () => {
  let release!: (value: string) => void;
  let signal!: AbortSignal;
  const waiting = skippableCorrection<string>(current => {
    signal = current;
    return new Promise(resolve => { release = resolve; });
  }, 1);
  assert.equal(await waiting.result, null);
  assert.equal(waiting.timedOut, true);
  assert.equal(signal.aborted, true);
  release('đề xuất quá hạn');
  assert.equal(await waiting.result, null);
});
