import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { bytesToBase64, VOICE_RECORDING_SECONDS, type VoiceProfile } from '../../../shared/voice-clone';
import { canRecordVoice, prepareVoiceSample, recordVoiceSample } from '../lib/voice-audio';
import FilePickerButton from './FilePickerButton';
import { Button, Icon, Spinner, VoiceAvatar } from './ui';

type Sample = File | { wav: Uint8Array<ArrayBuffer>; name: string };

export default function VoiceCloneManager({ disabled = false, selected, onUse, onChanged, pausePlayback }: {
  disabled?: boolean; selected: string; onUse: (id: string) => void; onChanged: () => Promise<unknown>; pausePlayback: () => void;
}) {
  const [profiles, setProfiles] = useState<VoiceProfile[] | null>(null);
  const [name, setName] = useState('');
  const [sample, setSample] = useState<Sample | null>(null);
  const [preview, setPreview] = useState('');
  const [listening, setListening] = useState(false);
  const [consent, setConsent] = useState(false);
  const [stage, setStage] = useState<'idle' | 'reading' | 'saving' | 'refreshing' | 'deleting'>('idle');
  const [captureStage, setCaptureStage] = useState<'requesting' | 'recording' | 'finishing' | null>(null);
  const capture = useRef<AbortController | null>(null);
  const stopCapture = useRef<(() => void) | null>(null);
  const previewAudio = useRef<HTMLAudioElement>(null);
  const busy = stage !== 'idle' || captureStage !== null;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profilesError, setProfilesError] = useState('');
  const refresh = useCallback(async () => {
    setProfilesError('');
    try { setProfiles(await api.voiceProfiles()); return true; }
    catch (reason) { setProfilesError((reason as Error).message); return false; }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const blob = sample && ('wav' in sample ? new Blob([sample.wav], { type: 'audio/wav' }) : sample);
    const url = blob ? URL.createObjectURL(blob) : '';
    setPreview(url);
    setListening(false);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [sample]);
  useEffect(() => {
    const leavePage = () => { if (document.hidden) capture.current?.abort(); };
    document.addEventListener('visibilitychange', leavePage);
    return () => {
      document.removeEventListener('visibilitychange', leavePage);
      capture.current?.abort();
      capture.current = null;
    };
  }, []);

  const selectFile = (file: File) => {
    setError('');
    if (!/\.(wav|mp3)$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
      setError('Chọn MP3 hoặc WAV tối đa 10 MiB.'); return;
    }
    setSample(file);
    setConsent(false);
  };
  const record = async () => {
    if (disabled || busy || capture.current) return;
    setError('');
    if (!canRecordVoice()) {
      setError('Thu âm cần trình duyệt hỗ trợ micro và trang HTTPS hoặc localhost. Bạn vẫn có thể chọn tệp.');
      return;
    }
    const session = new AbortController();
    capture.current = session;
    pausePlayback();
    previewAudio.current?.pause();
    setCaptureStage('requesting');
    try {
      const wav = await recordVoiceSample(session.signal, stop => {
        stopCapture.current = stop;
        setCaptureStage('recording');
      });
      if (session.signal.aborted) return;
      setSample({ name: 'Bản thu micro', wav });
      setConsent(false);
    } catch (reason) {
      if (!session.signal.aborted) setError((reason as Error).message);
    } finally {
      if (capture.current === session) {
        capture.current = null;
        stopCapture.current = null;
        setCaptureStage(null);
      }
    }
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || busy) return;
    if (!name.trim()) { setError('Nhập tên giọng.'); return; }
    if (!sample) { setError('Thu âm hoặc chọn tệp MP3, WAV.'); return; }
    if (!consent) { setError('Xác nhận bạn có quyền sử dụng giọng này.'); return; }
    previewAudio.current?.pause();
    setStage('reading'); setError(''); setNotice('');
    try {
      const bytes = 'wav' in sample ? sample.wav : await prepareVoiceSample(sample);
      setStage('saving');
      await api.createVoiceProfile(name.trim(), bytesToBase64(bytes), consent);
      setName(''); setSample(null); setConsent(false);
      setStage('refreshing');
      const [profilesReady, voicesReady] = await Promise.all([refresh(), onChanged()]);
      if (!profilesReady || voicesReady === false) throw new Error('Đã lưu mẫu, nhưng chưa cập nhật danh sách giọng. Hãy thử tải lại.');
      setNotice('Đã lưu giọng.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setStage('idle'); }
  };
  const remove = async (profile: VoiceProfile) => {
    if (disabled || busy || !window.confirm(`Xóa hồ sơ “${profile.name}” và mẫu giọng?`)) return;
    setStage('deleting'); setError(''); setNotice('');
    try {
      await api.removeVoiceProfile(profile.voiceProfileId);
      setProfiles(items => items?.filter(item => item.voiceProfileId !== profile.voiceProfileId) ?? null);
      await onChanged();
    }
    catch (reason) { setError((reason as Error).message); }
    finally { setStage('idle'); }
  };

  const blocked = disabled || busy;
  return <div className="voice-clone-panel">
    <form className="clone-form surface" aria-label="Thêm giọng" onSubmit={save}>
      <h2>Thêm giọng</h2>
      <label className="clone-name">Tên giọng<input type="text" value={name} maxLength={40} onChange={event => setName(event.target.value)} disabled={blocked} /></label>
      <div className="clone-sample-actions">
        <Button className="secondary-button" disabled={captureStage !== 'recording' && (disabled || busy)} onClick={() => {
          if (!stopCapture.current) { void record(); return; }
          setCaptureStage('finishing');
          stopCapture.current();
        }}>
          <Icon name="mic" size={16} />
          {captureStage === 'requesting' ? 'Đang mở micro…' : captureStage === 'recording' ? 'Dừng thu' : captureStage === 'finishing' ? 'Đang xử lý…' : sample && 'wav' in sample ? 'Thu lại' : 'Thu âm'}
        </Button>
        <FilePickerButton label="Chọn tệp" className="secondary-button"
          accept="audio/mpeg,audio/wav,.mp3,.wav" inputLabel="Mẫu giọng" disabled={disabled || busy} onFiles={files => selectFile(files[0])} />
      </div>
      {captureStage === 'recording' ? <small role="status">Đang thu, tối đa {VOICE_RECORDING_SECONDS} giây.</small> : !sample && <small>Thu 3–{VOICE_RECORDING_SECONDS} giây hoặc chọn MP3/WAV 3–60 giây, tối đa 10 MiB.</small>}
      {sample && preview && <div className="clone-sample control-glass">
        <Button className="icon-button" disabled={blocked} aria-label={listening ? 'Tạm dừng mẫu' : 'Nghe lại mẫu giọng'} onClick={() => {
          const audio = previewAudio.current;
          if (!audio) return;
          if (!audio.paused) { audio.pause(); return; }
          pausePlayback();
          void audio.play().catch(() => setError('Không phát được mẫu giọng.'));
        }}><Icon name={listening ? 'pause' : 'play'} size={16} /></Button>
        <span title={sample.name}>{sample.name}</span>
        <Button className="icon-button" aria-label="Bỏ mẫu" disabled={blocked} onClick={() => { setSample(null); setConsent(false); setError(''); }}><Icon name="close" size={16} /></Button>
        <audio key={preview} ref={previewAudio} src={preview} preload="metadata" onPlay={() => setListening(true)} onPause={() => setListening(false)} onEnded={() => setListening(false)} />
      </div>}
      <label className="clone-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={blocked || !sample} />Tôi có quyền sử dụng giọng này.</label>
      <Button type="submit" className="primary-button" disabled={blocked || !name.trim() || !sample || !consent}>
        {['reading', 'saving', 'refreshing'].includes(stage) ? <><Spinner /> Đang lưu</> : 'Lưu giọng'}
      </Button>
      {error && <p className="clone-error" role="alert">{error}</p>}
      {notice && <p className="clone-notice" role="status">{notice}</p>}
    </form>
    <section className="clone-library" aria-label="Giọng đã lưu">
      <h2>Giọng đã lưu</h2>
      <small>Dùng chung với người có cùng mã demo.</small>
      {profilesError && <p className="clone-error" role="alert">{profilesError} <Button className="text-button" onClick={() => void refresh()}>Thử lại</Button></p>}
      {profiles === null ? !profilesError && <p role="status">Đang tải giọng…</p> : profiles.length === 0 ? <p>Chưa có giọng nào.</p> :
        <ul>{profiles.map(profile => <li key={profile.voiceProfileId}>
          <Button className="clone-voice" disabled={blocked} aria-label={`Dùng giọng ${profile.name}`}
            aria-current={selected === profile.voiceProfileId ? 'true' : undefined} onClick={() => onUse(profile.voiceProfileId)}>
            <VoiceAvatar id={profile.name} /><span>{profile.name}</span>
            <Icon name={selected === profile.voiceProfileId ? 'check' : 'arrow'} size={15} />
          </Button>
          <Button className="icon-button delete-record" aria-label={`Xóa giọng ${profile.name}`} disabled={blocked} onClick={() => void remove(profile)}>
            <Icon name="trash" size={16} />
          </Button>
        </li>)}</ul>}
    </section>
  </div>;
}
