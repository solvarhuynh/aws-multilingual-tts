import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Keyboard, StyleSheet, TextInput, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, useAudioStream } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Action, Circle, Glass, Icon, Label } from './ui';
import { useStudio } from '../state/Studio';
import { usePlayback } from '../state/Playback';
import { api, DEMO } from '../lib/api';
import { base64Bytes } from '../lib/document';
import { bytesToBase64, inspectReferenceWav, VOICE_RECORDING_SECONDS, VOICE_SAMPLE_RATE, type VoiceProfile } from '../../../shared/voice-clone';
import { deleteVoiceRecording, recordVoiceSample } from '../lib/voice-recording';
import { Touch } from './Touch';

export default function VoiceCloneManager({ onChanged }: { onChanged: () => Promise<boolean> }) {
  const { colors, voice, selectVoice, preferences, updatePreferences, haptic } = useStudio();
  const { stop: stopPlayback } = usePlayback();
  const { stream } = useAudioStream({ sampleRate: VOICE_SAMPLE_RATE, channels: 1, encoding: 'int16' });
  const preview = useAudioPlayer(null);
  const { playing, didJustFinish, isLoaded } = useAudioPlayerStatus(preview);
  const [profiles, setProfiles] = useState<VoiceProfile[] | null>(null), [name, setName] = useState('');
  const [sample, setSample] = useState<{ fileName: string; base64: string; uri: string; duration: number; ownedFile: boolean } | null>(null);
  const [consent, setConsent] = useState(false), [working, setWorking] = useState(false), [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [captureStage, setCaptureStage] = useState<'requesting' | 'recording' | 'finishing' | null>(null);
  const capture = useRef<AbortController | null>(null);
  const stopCapture = useRef<(() => void) | null>(null);
  const busy = working || captureStage !== null;
  const previewUri = sample?.uri;
  const ownsPreviewFile = sample?.ownedFile;
  useEffect(() => {
    preview.replace(previewUri ?? null);
    if (!previewUri) return;
    return () => {
      if (previewUri.startsWith('blob:')) URL.revokeObjectURL(previewUri);
      else if (ownsPreviewFile) void deleteVoiceRecording(previewUri);
    };
  }, [preview, previewUri, ownsPreviewFile]);
  useFocusEffect(useCallback(() => () => {
    capture.current?.abort();
    preview.pause();
  }, [preview]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background' || (state === 'inactive' && stopCapture.current)) capture.current?.abort();
      if (state !== 'active') preview.pause();
    });
    return () => subscription.remove();
  }, [preview]);
  const refresh = useCallback(async () => setProfiles(await api.voiceProfiles()), []);
  useEffect(() => {
    let live = true;
    if (!DEMO) void api.voiceProfiles().then(items => { if (live) setProfiles(items); })
      .catch(reason => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, []);
  const choose = async () => {
    if (busy) return;
    preview.pause();
    setWorking(true); setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/wav', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      const cached = !!FileSystem.cacheDirectory && asset.uri.startsWith(FileSystem.cacheDirectory);
      let keep = false;
      try {
        if (!/\.wav$/i.test(asset.name) || (asset.size ?? 0) > 2 * 1024 * 1024) throw new Error('Chọn tệp WAV tối đa 2 MiB.');
        const bytes = asset.file ? new Uint8Array(await asset.file.arrayBuffer()) : base64Bytes(
          await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 }));
        const duration = inspectReferenceWav(bytes);
        setSample({ fileName: asset.name, base64: bytesToBase64(bytes), duration,
          uri: asset.file ? URL.createObjectURL(asset.file) : asset.uri, ownedFile: !asset.file && cached });
        setConsent(false);
        keep = !asset.file;
      } finally {
        if (!keep && cached) await deleteVoiceRecording(asset.uri);
      }
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); }
  };
  const record = async () => {
    if (!stream || busy || capture.current) return;
    const session = new AbortController();
    capture.current = session;
    Keyboard.dismiss();
    preview.pause();
    stopPlayback();
    setError(''); setCaptureStage('requesting');
    try {
      const result = await recordVoiceSample(stream, session.signal, stop => {
        stopCapture.current = stop;
        setCaptureStage('recording');
      });
      if (!result) return;
      if (session.signal.aborted) { await deleteVoiceRecording(result.uri); return; }
      setSample({ ...result, fileName: 'Bản thu micro', ownedFile: true });
      setConsent(false);
    } catch (reason) {
      if (!session.signal.aborted) setError((reason as Error).message || 'Không thu được âm thanh. Hãy thử lại.');
    } finally {
      capture.current = null;
      stopCapture.current = null;
      setCaptureStage(null);
    }
  };
  const save = async () => {
    if (!sample || !consent || !name.trim() || busy) return;
    preview.pause();
    setWorking(true); setError(''); setNotice('');
    try {
      await api.createVoiceProfile(name.trim(), sample.base64, consent);
      setName(''); setSample(null); setConsent(false);
      const [, catalogReady] = await Promise.all([refresh(), onChanged()]);
      setNotice(catalogReady ? 'Đã lưu giọng.' : 'Đã lưu giọng. Hãy tải lại danh sách giọng.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setWorking(false); }
  };
  const remove = (profile: VoiceProfile) => Alert.alert('Xóa hồ sơ giọng?', `Xóa “${profile.name}” và mẫu WAV đã lưu?`, [
    { text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => { void (async () => {
      setWorking(true); setError(''); setNotice(''); try {
        await api.removeVoiceProfile(profile.voiceProfileId);
        setProfiles(items => items?.filter(item => item.voiceProfileId !== profile.voiceProfileId) ?? null);
        await onChanged();
      }
      catch (reason) { setError((reason as Error).message); } finally { setWorking(false); }
    })(); } },
  ]);
  return <>
    <View style={[styles.form, { borderColor: colors.line, backgroundColor: colors.surface }]}>
      <Label size={18} weight="600">Thêm giọng</Label>
      <TextInput accessibilityLabel="Tên giọng" value={name} onChangeText={setName} maxLength={40} placeholder="Tên giọng"
        placeholderTextColor={colors.faint} editable={!busy} style={[styles.input, { borderColor: colors.line, color: colors.text }]} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {!!stream && <Action icon={captureStage === 'recording' ? 'stop' : 'mic'} disabled={busy && captureStage !== 'recording'} onPress={() => {
          if (!stopCapture.current) { void record(); return; }
          setCaptureStage('finishing');
          stopCapture.current();
        }}>{captureStage === 'requesting' ? 'Đang mở micro…' : captureStage === 'recording' ? 'Dừng thu' : captureStage === 'finishing' ? 'Đang xử lý…' : sample ? 'Thu lại' : 'Thu âm'}</Action>}
        <Action icon="upload" disabled={busy} onPress={() => void choose()}>Chọn tệp WAV</Action>
      </View>
      {captureStage === 'recording' ? <Label size={12} muted>Đang thu, tối đa {VOICE_RECORDING_SECONDS} giây.</Label> : !sample && <Label size={12} muted>{stream ? `Thu 3–${VOICE_RECORDING_SECONDS} giây hoặc chọn WAV 3–60 giây.` : 'WAV 3–60 giây, tối đa 2 MiB.'}</Label>}
      {sample && <Glass style={{ padding: 4 }}>
        <View style={styles.row}>
          <Circle name={playing ? 'pause' : 'play'} label={playing ? 'Tạm dừng mẫu' : 'Nghe lại mẫu giọng'} disabled={busy || !isLoaded} onPress={() => {
            if (playing) { preview.pause(); return; }
            stopPlayback();
            if (didJustFinish || preview.currentTime >= preview.duration) void preview.seekTo(0).then(() => preview.play()).catch(() => {});
            else preview.play();
          }} />
          <View style={{ flex: 1, minWidth: 0 }}><Label size={13} lines={1}>{sample.fileName}</Label>
            <Label size={12} muted>{sample.duration.toFixed(1).replace('.', ',')} giây</Label></View>
          <Circle name="close" label="Bỏ mẫu" disabled={busy} onPress={() => { preview.pause(); setSample(null); setConsent(false); setError(''); }} />
        </View>
      </Glass>}
      <Touch accessibilityRole="checkbox" accessibilityState={{ checked: consent, disabled: busy || !sample }} disabled={busy || !sample} onPress={() => setConsent(value => !value)}
        style={[styles.row, { minHeight: 44, opacity: sample ? 1 : .55 }]}>
        <View style={[styles.check, { borderColor: consent ? colors.blue : colors.secondary }]}>{consent && <Icon name="check" color={colors.blue} size={14} />}</View>
        <Label size={13} style={{ flex: 1 }}>Tôi có quyền sử dụng giọng này.</Label>
      </Touch>
      <Action primary disabled={busy || !name.trim() || !sample || !consent} onPress={() => void save()}>{working ? 'Đang xử lý…' : 'Lưu giọng'}</Action>
      {!!error && <Label size={13} style={{ color: colors.danger }}>{error}</Label>}
      {!!notice && <Label size={13} style={{ color: colors.blue }}>{notice}</Label>}
    </View>
    <View style={styles.library}>
      <Label size={18} weight="600">Giọng đã lưu</Label>
      <Label size={12} muted>Dùng chung với người có cùng mã demo.</Label>
      {profiles === null ? error
        ? <Action onPress={() => { setError(''); void refresh().catch(reason => setError(reason.message)); }}>Thử lại</Action>
        : <Label size={13} muted>Đang tải giọng…</Label>
        : !profiles.length && <Label size={13} muted>Chưa có giọng nào.</Label>}
      {profiles?.map(profile => {
        const key = `vi-VN/${profile.voiceProfileId}`, saved = preferences.favorites.includes(key);
        return <View key={profile.voiceProfileId} style={[styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}>
          <Touch accessibilityRole="button" accessibilityState={{ selected: voice === profile.voiceProfileId }}
            accessibilityLabel={`Dùng giọng ${profile.name}`} disabled={busy}
            onPress={() => { selectVoice('vi-VN', profile.voiceProfileId); haptic(); }} style={[styles.row, { flex: 1, minWidth: 0, minHeight: 50 }]}>
            <Icon name="mic" size={17} color={colors.blue} /><Label size={14} style={{ flex: 1 }}>{profile.name}</Label>
            {voice === profile.voiceProfileId && <Icon name="check" size={16} color={colors.blue} />}
          </Touch>
          <Circle label={saved ? `Bỏ yêu thích ${profile.name}` : `Yêu thích ${profile.name}`} name={saved ? 'heartFill' : 'heart'}
            onPress={() => updatePreferences({ favorites: saved ? preferences.favorites.filter(id => id !== key) : [...preferences.favorites, key] })} />
          <Circle label={`Xóa giọng ${profile.name}`} name="trash" disabled={busy} onPress={() => remove(profile)} />
        </View>;
      })}
    </View>
  </>;
}

const styles = StyleSheet.create({
  form: { gap: 12, padding: 14, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth },
  input: { minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12 },
  row: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  library: { gap: 8, padding: 8 },
  check: { width: 20, height: 20, borderWidth: 1, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
});
