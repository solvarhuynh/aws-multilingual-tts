import { LIVE_OUTPUT_RATE } from "./live";

/** Bộ lọc + tự tăng âm lượng micro để Gemini Live nghe rõ và ít bị ù nền. */
export class MicSignal {
  private previousInput = 0;
  private previousOutput = 0;
  private gain = 1;

  reset() {
    this.previousInput = 0;
    this.previousOutput = 0;
    this.gain = 1;
  }

  process(raw: Uint8Array, rate: number): { pcm: Uint8Array; rms: number } {
    const source = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const pcm = new Uint8Array(raw.length);
    const output = new DataView(pcm.buffer);
    // High-pass nhẹ ~78 Hz: loại rung/ù trầm, giữ giọng nói.
    const coefficient = Math.exp((-2 * Math.PI * 78) / rate);
    let energy = 0;
    for (let offset = 0; offset + 1 < raw.length; offset += 2) {
      const input = source.getInt16(offset, true);
      const filtered = coefficient * (this.previousOutput + input - this.previousInput);
      this.previousInput = input;
      this.previousOutput = filtered;
      energy += filtered * filtered;
      output.setInt16(offset, Math.max(-32768, Math.min(32767, filtered)), true);
    }
    const rms = Math.sqrt(energy / Math.max(1, raw.length >> 1)) / 32768;
    const target = rms >= 0.004 ? Math.max(1, Math.min(3.2, 0.08 / rms)) : 1;
    const previousGain = this.gain;
    this.gain += (target - this.gain) * (target > this.gain ? 0.45 : 0.7);
    for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
      const gain = previousGain + ((this.gain - previousGain) * (offset + 2)) / pcm.length;
      const sample = Math.max(-31456, Math.min(31456, output.getInt16(offset, true) * gain));
      output.setInt16(offset, Math.round(sample), true);
    }
    return { pcm, rms };
  }
}

export function pcmLevel(pcm: Uint8Array): number {
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let total = 0;
  let count = 0;
  for (let index = 0; index + 1 < pcm.length; index += 12) {
    const value = samples.getInt16(index, true) / 32768;
    total += value * value;
    count++;
  }
  return Math.sqrt(total / (count || 1));
}

/** Một hệ số khuếch đại cho cả câu để không làm lệch trọng âm và ngắt nghỉ. */
export class ReplyVolume {
  private readonly gain: number;

  constructor(utterance: Uint8Array, sampleRate = LIVE_OUTPUT_RATE) {
    const samples = new DataView(utterance.buffer, utterance.byteOffset, utterance.byteLength);
    const window = Math.max(2, Math.floor(sampleRate / 50)) * 2;
    let total = 0;
    let active = 0;
    for (let start = 0; start < utterance.length; start += window) {
      let energy = 0;
      let count = 0;
      const end = Math.min(start + window, utterance.length & ~1);
      for (let offset = start; offset + 1 < end; offset += 8) {
        energy += (samples.getInt16(offset, true) / 32768) ** 2;
        count++;
      }
      if (count && energy / count >= 0.017 ** 2) {
        total += energy;
        active += count;
      }
    }
    this.gain = active ? Math.min(7, Math.max(1, 0.33 / Math.sqrt(total / active))) : 1;
  }

  sample(sample: number): number {
    const amplified = sample * this.gain;
    const peak = Math.abs(amplified);
    return peak <= 0.7 ? amplified : Math.sign(amplified) * (0.7 + 0.27 * (1 - Math.exp(-((peak - 0.7) / 0.27))));
  }
}

/** PCM 16-bit mono → mẫu float đã chuẩn hóa âm lượng cho Web Audio. */
export function replySamples(pcm: Uint8Array, sampleRate = LIVE_OUTPUT_RATE): Float32Array {
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const volume = new ReplyVolume(pcm, sampleRate);
  const frame = new Float32Array(Math.floor(pcm.length / 2));
  for (let index = 0; index < frame.length; index++) {
    frame[index] = volume.sample(samples.getInt16(index * 2, true) / 32768);
  }
  return frame;
}

const LEVEL_WINDOW = 0.04;

/** RMS theo từng cửa sổ 40 ms để hình ảnh bám đúng đoạn đang phát. */
export function levelTrack(length: number, sample: (index: number) => number, rate = LIVE_OUTPUT_RATE): Float32Array {
  const window = Math.max(1, Math.round(rate * LEVEL_WINDOW));
  const levels = new Float32Array(Math.ceil(length / window));
  for (let slot = 0; slot < levels.length; slot++) {
    let total = 0;
    let count = 0;
    for (let index = slot * window; index < Math.min(length, (slot + 1) * window); index += 6) {
      total += sample(index) ** 2;
      count++;
    }
    levels[slot] = Math.sqrt(total / (count || 1));
  }
  return levels;
}

export function levelAt(levels: Float32Array, seconds: number): number {
  return seconds < 0 ? 0 : levels[Math.floor(seconds / LEVEL_WINDOW)] ?? 0;
}

/** PCM 16-bit mono → file WAV để trình phát nền tảng đọc được. */
export function pcmToWav(pcm: Uint8Array, sampleRate = LIVE_OUTPUT_RATE): Uint8Array {
  const size = pcm.length & ~1;
  const result = new Uint8Array(44 + size);
  const header = new DataView(result.buffer, result.byteOffset, result.byteLength);
  header.setUint32(0, 0x52494646);
  header.setUint32(4, 36 + size, true);
  header.setUint32(8, 0x57415645);
  header.setUint32(12, 0x666d7420);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461);
  header.setUint32(40, size, true);
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const volume = new ReplyVolume(pcm, sampleRate);
  const fade = Math.min(Math.round(sampleRate * 0.003), Math.floor(size / 4));
  for (let offset = 0; offset < size; offset += 2) {
    const edge = fade ? Math.min(1, offset / (fade * 2), (size - 2 - offset) / (fade * 2)) : 1;
    const value = volume.sample(samples.getInt16(offset, true) / 32768) * edge;
    header.setInt16(44 + offset, Math.max(-32768, Math.min(32767, Math.round(value * 32767))), true);
  }
  return result;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let index = 0; index < BASE64_ALPHABET.length; index++) table[BASE64_ALPHABET.charCodeAt(index)] = index;
  return table;
})();

/** Mã hóa base64 thuần JS để chạy giống nhau trên trình duyệt, Hermes và Node. */
export function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const a = bytes[offset];
    const b = offset + 1 < bytes.length ? bytes[offset + 1] : 0;
    const c = offset + 2 < bytes.length ? bytes[offset + 2] : 0;
    output += BASE64_ALPHABET[a >> 2] + BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)];
    output += offset + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : "=";
    output += offset + 2 < bytes.length ? BASE64_ALPHABET[c & 63] : "=";
  }
  return output;
}

/** Giải mã base64 chặt chẽ; trả null khi gói méo thay vì ném lỗi. */
export function decodeBase64(value: string): Uint8Array | null {
  if (typeof value !== "string" || value.length % 4 !== 0) return null;
  let padding = 0;
  if (value.endsWith("==")) padding = 2;
  else if (value.endsWith("=")) padding = 1;
  const length = (value.length / 4) * 3 - padding;
  if (length < 0) return null;
  const output = new Uint8Array(length);
  let position = 0;
  for (let offset = 0; offset < value.length; offset += 4) {
    const chunk = [0, 0, 0, 0];
    for (let index = 0; index < 4; index++) {
      const char = value.charCodeAt(offset + index);
      if (char === 61 && offset + 4 === value.length && index >= 4 - padding) {
        chunk[index] = 0;
        continue;
      }
      if (char >= 128) return null;
      const decoded = BASE64_LOOKUP[char];
      if (decoded < 0) return null;
      chunk[index] = decoded;
    }
    if (position < length) output[position++] = (chunk[0] << 2) | (chunk[1] >> 4);
    if (position < length) output[position++] = ((chunk[1] & 15) << 4) | (chunk[2] >> 2);
    if (position < length) output[position++] = ((chunk[2] & 3) << 6) | chunk[3];
  }
  return output;
}
