import type { PropsWithChildren, ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { Circle, Glass } from './ui';
import { Header, KeyboardArea, PageScroll, ScreenFrame } from './layout';
import { useKeyboardState } from '../hooks/useKeyboard';
import { useTheme } from '../state/Theme';
import { useLayout } from '../hooks/useLayout';
import { BlurScene } from './BlurScene';

export default function Sheet({ title, visible, close, children, left, compact = false }: PropsWithChildren<{ title: string; visible: boolean; close: () => void; left?: ReactNode; compact?: boolean }>) {
  const { reducedMotion } = useTheme();
  const keyboard = useKeyboardState();
  const { usableHeight, insets } = useLayout();
  if (compact) return <Modal visible={visible} transparent presentationStyle="overFullScreen"
    animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 8,
      paddingTop: insets.top + 12, paddingBottom: Math.max(8, insets.bottom) }}>
      <Pressable aria-hidden tabIndex={-1} importantForAccessibility="no-hide-descendants" accessible={false} onPress={close}
        style={{ position: 'absolute', inset: 0, backgroundColor: '#00000055' }} />
      <Glass style={{ width: '100%', maxWidth: 560, maxHeight: Math.min(680, usableHeight - 20), flexShrink: 1 }}>
        <Header title={title} left={left} right={<Circle name="close" label={`Đóng ${title.toLowerCase()}`} onPress={close} />} />
        <PageScroll key={title} edge={false} style={{ flex: undefined, flexGrow: 0, flexShrink: 1, flexBasis: 'auto' }} contentContainerStyle={{ gap: 12 }}>{children}</PageScroll>
      </Glass>
    </View>
  </Modal>;
  return <Modal visible={visible} presentationStyle="pageSheet" animationType={reducedMotion ? 'none' : 'slide'} onRequestClose={close}>
    <BlurScene><ScreenFrame bottom={!keyboard.visible}><KeyboardArea>
      <Header title={title} left={left} right={<Circle name="close" label={`Đóng ${title.toLowerCase()}`} onPress={close} />} />
      <PageScroll key={title} blurTarget>{children}</PageScroll>
    </KeyboardArea></ScreenFrame></BlurScene>
  </Modal>;
}
