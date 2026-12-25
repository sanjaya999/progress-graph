/** The code two people compare to know nobody sits between them. */
import type { SocialPerson } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Loading, Sheet, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { social } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { firstName } from '../Face';
import { useAction } from '../kit';

export function SecuritySheet({ person, changed, visible, onClose }: { person: SocialPerson; changed: boolean; visible: boolean; onClose: () => void }) {
  const { colors, surfaces } = useTheme();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  useEffect(() => {
    if (!visible) return;
    let isCurrent = true;
    setCode(null);
    setError(null);
    social.safetyCode(person.id).then(
      (next) => isCurrent && setCode(next),
      (reason: unknown) => isCurrent && setError(errorMessage(reason)),
    );
    return () => {
      isCurrent = false;
    };
  }, [visible, person.id, person.publicKey]);

  return (
    <Sheet
      visible={visible}
      title="Security code"
      onClose={onClose}
      footer={
        changed && code ? (
          <Button
            label="It matches"
            loading={busy === 'trust'}
            onPress={() => void run('trust', () => social.trustKey(person.id, code)).then((worked) => worked && onClose())}
          />
        ) : undefined
      }
    >
      <T muted>
        {changed
          ? `${firstName(person.name)} has a new code, usually after changing phones. Compare it in person or on a call.`
          : `Same digits on ${firstName(person.name)}’s phone? Then only you two can read this chat.`}
      </T>
      <View
        style={{
          minHeight: 120,
          justifyContent: 'center',
          padding: SPACE.lg,
          borderRadius: RADIUS.lg,
          borderWidth: HAIRLINE,
          borderColor: colors.hairline,
          backgroundColor: surfaces.sunken,
        }}
      >
        {error ? (
          <T color={colors.miss} accessibilityRole="alert" style={{ textAlign: 'center' }}>
            {error}
          </T>
        ) : code ? (
          <View accessible accessibilityLabel={code.split('').join(' ')} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.lg }}>
            {code.split(' ').map((group, index) => (
              <T key={index} variant="heading" maxFontSizeMultiplier={1.3} style={{ letterSpacing: 2, width: 84, textAlign: 'center' }}>
                {group}
              </T>
            ))}
          </View>
        ) : (
          <Loading />
        )}
      </View>
    </Sheet>
  );
}
