import { requestRecordingPermissionsAsync, setAudioModeAsync, type AudioStream } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import { inspectReferenceWav, VOICE_RECORDING_SECONDS } from '../../../shared/voice-clone';
import { base64Bytes } from './document';

export const deleteVoiceRecording = (uri: string) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});

export async function recordVoiceSample(stream: AudioStream, signal: AbortSignal, onStart: (stop: () => void) => void) {
  const { granted, canAskAgain } = await requestRecordingPermissionsAsync();
  if (signal.aborted) return null;
  if (!granted) throw new Error(canAskAgain ? 'Cho phép dùng micro để thu âm.' : 'Bật quyền micro cho ứng dụng trong Cài đặt.');

  let uri: string | undefined;
  let finalized = false;
  try {
    await stream.start();
    if (signal.aborted) return null;
    ({ uri } = await stream.startFileRecordingAsync({ format: 'wav' }));
    if (signal.aborted) return null;
    await new Promise<void>(resolve => {
      const stop = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        resolve();
      };
      const timer = setTimeout(stop, VOICE_RECORDING_SECONDS * 1000);
      signal.addEventListener('abort', stop, { once: true });
      onStart(stop);
    });
    if (signal.aborted) return null;
    const result = await stream.stopFileRecordingAsync();
    uri = result.uri;
    finalized = true;
  } finally {
    try { stream.stop(); } catch { /* Expo có thể đã giải phóng stream khi màn hình đóng. */ }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
    if (uri && (!finalized || signal.aborted)) await deleteVoiceRecording(uri);
  }
  if (signal.aborted) return null;
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const duration = inspectReferenceWav(base64Bytes(base64));
    return { uri, base64, duration };
  } catch (error) {
    await deleteVoiceRecording(uri);
    throw error;
  }
}
