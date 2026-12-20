import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRef, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useNavigation } from 'expo-router';
import { Action, Circle, Empty, Icon, Label, SearchField } from '../../components/ui';
import { Page } from '../../components/layout';
import { useStudio } from '../../state/Studio';
import { usePlayback } from '../../state/Playback';
import { covers, date, languageNames, normalize, recordingStatus, voiceName, type Recording } from '../../lib/model';

export default function Library() {
  const navigation = useNavigation();
  const { colors, history, languages, removeRecording, setNotice, refresh, refreshing, historyState, cursor, setDraft } = useStudio();
  const { current, playing, play, toggle, clear } = usePlayback();
  const [query, setQuery] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const deleteLock = useRef(false);
  const items = history.filter(r => normalize(`${r.text} ${voiceName(languages, r.voice)} ${languageNames[r.lang]}`).includes(normalize(query)));
  const remove = (record: Recording) => {
    const execute = async () => {
      if (deleteLock.current) return;
      deleteLock.current = true; setDeleting(record.jobId);
      try { await removeRecording(record.jobId); clear(record.jobId); }
      catch (error) { setNotice(error instanceof Error ? error.message : 'Chưa xóa được bản thu.'); }
      finally { deleteLock.current = false; setDeleting(null); }
    };
    if (Platform.OS === 'web') { if (window.confirm('Xóa bản thu này?')) void execute(); }
    else Alert.alert('Xóa bản thu?', 'Bạn sẽ không thể khôi phục bản thu đã xóa.', [{ text: 'Giữ lại', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => void execute() }]);
  };
  return <Page tabs title="Bản thu" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.blue} />}>
      <SearchField value={query} onChange={setQuery} label="Tìm bản thu" placeholder="Tìm trong bản thu của bạn…" />
      {items.length > 0 && <Label muted size={14}>{items.length} bản thu{query ? ' phù hợp' : ' đã lưu'}</Label>}
      {items.map((record, index) => {
        const selected = current?.jobId === record.jobId;
        return <View key={record.jobId} style={[styles.record, { backgroundColor: colors.surface }]}>
          <View style={styles.recordTop}><Pressable accessibilityRole={record.status === 'DONE' ? 'button' : undefined}
            accessibilityLabel={record.status === 'DONE' ? `Mở bản thu ${record.title || record.text}` : undefined} disabled={record.status !== 'DONE'}
            onPress={() => { void play(record).then(opened => { if (opened && navigation.isFocused()) router.push('/recording'); }); }} style={styles.recordMain}>
            <LinearGradient colors={covers[index % covers.length]} style={styles.cover}><Icon name="wave" color="#FFFFFF" size={28} /></LinearGradient>
            <View style={{ flex: 1, minWidth: 0, gap: 8 }}><Label weight="600" size={18} lines={2}>{record.title || record.text}</Label><Label size={12} muted lines={1}>{date(record.createdAt)} · {voiceName(languages, record.voice)}</Label>
              <Label size={12} muted>{languageNames[record.lang] ?? record.lang}{record.local ? ' · Nghe trên máy' : ''}</Label></View></Pressable>
            <Circle name="trash" label="Xóa bản thu" size={36} disabled={deleting === record.jobId || record.status === 'PENDING' || record.status === 'PROCESSING'} onPress={() => remove(record)} />
          </View>
          {record.status === 'DONE' ? <View style={[styles.inlinePlayer, { backgroundColor: colors.raised }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={selected && playing ? 'Dừng bản thu' : 'Nghe bản thu'} onPress={() => selected ? void toggle() : void play(record)} style={styles.inlineControl}>
              <Icon name={selected && playing ? 'pause' : 'play'} size={20} /></Pressable>
            <View accessibilityElementsHidden style={styles.bars}>{Array.from({ length: 36 }, (_, i) =>
              <View key={i} style={{ flex: 1, borderRadius: 4, height: 5 + ((i * 17 + index * 11) % 28), backgroundColor: selected && playing ? colors.blue : colors.faint, opacity: 0.7 }} />)}</View>
            <Pressable accessibilityRole="button" accessibilityLabel="Chỉnh sửa nội dung" onPress={() => { setDraft(record.text); router.push('/compose'); }} style={styles.inlineControl}><Icon name="file" size={20} color={colors.secondary} /></Pressable>
          </View> : <View style={styles.statusRow}>
            <Label size={13} style={{ color: record.status === 'FAILED' ? colors.danger : colors.orange }}>{recordingStatus[record.status]}</Label>
            {record.status === 'FAILED' && <Action icon="file" onPress={() => { setDraft(record.text); router.push('/compose'); }}>Dùng lại nội dung</Action>}
          </View>}
        </View>;
      })}
      {items.length === 0 && (
        !history.length && (historyState === 'loading' || refreshing) ?
          <View style={styles.placeholder} accessibilityLiveRegion="polite"><ActivityIndicator color={colors.blue} /><Label muted>Đang tải bản thu…</Label></View>
          : !history.length && historyState === 'error' ?
            <><Empty icon="library" title="Chưa tải được bản thu" detail="Kiểm tra kết nối hoặc mã truy cập trong Cài đặt." />
              <Action onPress={() => void refresh()}>Thử lại</Action></>
            : <><Empty icon="library" title={query ? 'Không tìm thấy bản thu' : 'Chưa có bản thu'}
                detail={query ? 'Tìm theo nội dung hoặc tên giọng.' : 'Bản thu mới sẽ được lưu ở đây.'} />
              {!query && <Action primary icon="plus" onPress={() => router.push('/compose')}>Tạo bản thu</Action>}</>
      )}
      {cursor && <Action disabled={refreshing} onPress={() => void refresh(true)}>Tải thêm bản thu</Action>}
  </Page>;
}
const styles = StyleSheet.create({
  record: { gap: 12, padding: 14, borderRadius: 22, borderCurve: 'continuous' }, recordTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  recordMain: { flex: 1, minWidth: 0, flexDirection: 'row', gap: 12, alignItems: 'center' },
  cover: { width: 64, height: 82, flexShrink: 0, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  inlinePlayer: { flexDirection: 'row', alignItems: 'center', borderRadius: 28, padding: 6, gap: 10 },
  inlineControl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  placeholder: { alignItems: 'center', padding: 24, gap: 10 },
  bars: { flex: 1, height: 34, flexDirection: 'row', alignItems: 'center', gap: 3 },
});
