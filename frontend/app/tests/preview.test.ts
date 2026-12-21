import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { geminiVoiceSampleHint, voiceSampleUrl } from '../../shared/voice-preview';
import azureSamples from '../../shared/azure-voice-samples.json';

test('Mẫu Amazon Polly có URL tĩnh ở gốc CloudFront', () => {
  assert.equal(voiceSampleUrl('https://sample.cloudfront.net/api', 'polly', 'en-US', 'Joanna'),
    'https://sample.cloudfront.net/voice-samples/v1/polly/en-US/Joanna.mp3');
});

test('Mẫu Azure chính thức không phụ thuộc clip đã xuất bản trên CloudFront', () => {
  assert.equal(voiceSampleUrl('/api', 'azure', 'vi-VN', 'vi-VN-HoaiMyNeural'),
    'https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/vi-VN-HoaiMy-General-Audio.wav');
  assert.equal(voiceSampleUrl('https://sample.cloudfront.net', 'azure', 'en-US', 'en-US-JennyNeural'),
    'https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/en-US-Jenny-General-audio.wav');
  assert.equal(voiceSampleUrl('/api', 'azure', 'cmn-CN', 'zh-CN-XiaoxiaoNeural'),
    'https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/zh-CN-XiaoXiao-General-Audio.wav');
});

test('Giữ mẫu CloudFront cho giọng Azure chưa có trong danh sách công khai', () => {
  assert.equal(voiceSampleUrl('/api', 'azure', 'vi-VN', 'NewVoice'),
    '/voice-samples/v1/azure/vi-VN/NewVoice.mp3');
});

test('Gemini dùng WAV Google cho cả local và CloudFront, có nhãn đúng ngôn ngữ mẫu', () => {
  assert.equal(voiceSampleUrl('http://localhost:8000', 'gemini', 'vi-VN', 'Kore'),
    'https://www.gstatic.com/aistudio/voices/samples/Kore.wav');
  assert.equal(voiceSampleUrl('https://sample.cloudfront.net', 'gemini', 'en-US', 'Kore'),
    'https://www.gstatic.com/aistudio/voices/samples/Kore.wav');
  assert.match(geminiVoiceSampleHint, /tiếng Anh/);
});

test('Danh sách mẫu phủ mọi giọng Gemini trong catalog, giữ đúng chữ hoa của URL', () => {
  const registry = JSON.parse(readFileSync(new URL('../../../backend/m2-trung-khang/config/voices.gemini.json', import.meta.url), 'utf8'));
  for (const { id } of registry._voices) {
    assert.equal(voiceSampleUrl('/api', 'gemini', 'vi-VN', id),
      `https://www.gstatic.com/aistudio/voices/samples/${id}.wav`);
  }
  assert.equal(voiceSampleUrl('/api', 'gemini', 'vi-VN', 'kore'), null);
  assert.equal(voiceSampleUrl('/api', 'gemini', 'vi-VN', 'Unknown'), null);
});

test('Danh sách mẫu Azure chỉ chứa tên tệp WAV của đúng locale và không chứa URL ký', () => {
  for (const [voice, filename] of Object.entries(azureSamples)) {
    assert.match(filename, /^[A-Za-z0-9_-]+\.wav$/);
    const locale = voice.split('-').slice(0, 2).join('-');
    const url = new URL(voiceSampleUrl('/api', 'azure', locale, voice)!);
    assert.equal(url.origin, 'https://ai.azure.com');
    assert.equal(url.search, '');
    assert.ok(url.pathname.endsWith(`/${filename}`));
  }
});

test('Từ chối nguồn không có mẫu công khai và ID có thể thoát khỏi prefix', () => {
  assert.equal(voiceSampleUrl('/api', 'vieneu', 'vi-VN', 'private-profile'), null);
  assert.equal(voiceSampleUrl('/api', 'polly', 'en-US', '../Joanna'), null);
  assert.equal(voiceSampleUrl('/api', 'polly', 'en%2FUS', 'Joanna'), null);
  assert.equal(voiceSampleUrl('file:///tmp', 'polly', 'en-US', 'Joanna'), null);
});
