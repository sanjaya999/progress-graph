/** The way back to a call that goes on behind another screen. */
import { callLine } from '@progress-graph/core';
import type { CallView } from '@progress-graph/core';
import { Phone, Video } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';

import { T } from '../../components/ui';
import { RADIUS, SPACE } from '../../lib/tokens';
import { claimBanner, open, useCall } from './call';
import { CALL } from './look';

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Bar({ view, wide }: { view: CallView; wide: boolean }) {
  const line = callLine(view, useNow());
  const Icon = view.isVideo ? Video : Phone;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Return to call, ${line}`}
      onPress={open}
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACE.sm,
        minHeight: wide ? 44 : 36,
        paddingHorizontal: SPACE.lg,
        borderRadius: wide ? undefined : RADIUS.pill,
        backgroundColor: CALL.answer,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Icon size={16} color={CALL.ink} strokeWidth={2.2} />
      <T variant="label" color={CALL.ink} maxFontSizeMultiplier={1.4}>
        {line}
      </T>
    </Pressable>
  );
}

export const BannerPill = ({ view }: { view: CallView }) => <Bar view={view} wide={false} />;

/** Across the top of a chat. Draws nothing without a call. */
export function CallBanner() {
  const { view, isOpen } = useCall();
  const isShown = view !== null && !isOpen;
  useEffect(() => (isShown ? claimBanner() : undefined), [isShown]);
  return isShown ? <Bar view={view} wide /> : null;
}
