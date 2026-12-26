/** Mounted once, above every screen: the call itself, and the way back to it. */
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChats, useSocialStatus } from '../../lib/social';
import { SPACE } from '../../lib/tokens';
import { hangUp, hidden, minimize, observe, resume, setUser, shown, useCall } from './call';
import { BannerPill } from './CallBanner';
import { CallScreen } from './CallScreen';

export function CallHost() {
  const { view, isOpen, banners } = useCall();
  const status = useSocialStatus();
  const { chats } = useChats();
  const insets = useSafeAreaInsets();

  useEffect(resume, []);

  // `loading` is the account opening again, which must not end a call.
  const userId = status.state === 'ready' ? status.me.id : null;
  const isKnown = status.state !== 'loading';
  useEffect(() => {
    if (isKnown) setUser(userId);
  }, [isKnown, userId]);

  useEffect(() => {
    if (!userId) return;
    for (const { call } of chats) if (call) observe(call);
  }, [chats, userId]);

  const isShown = view !== null && isOpen;
  useEffect(() => {
    if (isShown) return hidden;
  }, [isShown]);

  // Android copies the colour of the status bar icons when the window opens, so the window waits a frame for it.
  const [isLit, setIsLit] = useState(false);
  useEffect(() => {
    if (!isShown) return;
    const frame = requestAnimationFrame(() => setIsLit(true));
    return () => {
      cancelAnimationFrame(frame);
      setIsLit(false);
    };
  }, [isShown]);

  return (
    <>
      {isShown ? <StatusBar style="light" /> : null}
      <Modal
        visible={isShown && isLit}
        animationType="fade"
        statusBarTranslucent
        onShow={shown}
        // Back leaves a running call on, and declines nothing.
        onRequestClose={() => (view?.phase === 'ended' ? hangUp() : minimize())}
      >
        {view ? <CallScreen view={view} /> : null}
      </Modal>
      {view && !isOpen && banners === 0 ? (
        <View pointerEvents="box-none" style={[styles.floating, { top: insets.top + SPACE.xs }]}>
          <BannerPill view={view} />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  floating: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
