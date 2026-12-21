import assert from 'node:assert/strict';
import test from 'node:test';
import { voiceSampleUrl } from '../../shared/voice-preview';

test('Mẫu Amazon Polly có URL tĩnh ở gốc CloudFront', () => {
  assert.equal(voiceSampleUrl('https://sample.cloudfront.net/api', 'polly', 'en-US', 'Joanna'),
    'https://sample.cloudfront.net/voice-samples/v1/polly/en-US/Joanna.mp3');
});

test('Mẫu Azure và Gemini dùng cùng quy ước đường dẫn trên web và app', () => {
  assert.equal(voiceSampleUrl('/api', 'azure', 'vi-VN', 'vi-VN-HoaiMyNeural'),
    '/voice-samples/v1/azure/vi-VN/vi-VN-HoaiMyNeural.mp3');
  assert.equal(voiceSampleUrl('http://localhost:8000', 'gemini', 'vi-VN', 'Kore'),
    'http://localhost:8000/voice-samples/v1/gemini/vi-VN/Kore.mp3');
});

test('Từ chối nguồn không có mẫu công khai và ID có thể thoát khỏi prefix', () => {
  assert.equal(voiceSampleUrl('/api', 'vieneu', 'vi-VN', 'private-profile'), null);
  assert.equal(voiceSampleUrl('/api', 'polly', 'en-US', '../Joanna'), null);
  assert.equal(voiceSampleUrl('/api', 'polly', 'en%2FUS', 'Joanna'), null);
  assert.equal(voiceSampleUrl('file:///tmp', 'polly', 'en-US', 'Joanna'), null);
});
