/** First run, and the three ways in on a phone that does not have the account's key yet. */
import { SOCIAL_LIMITS } from '@progress-graph/core';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, useWindowDimensions, View } from 'react-native';

import { closeModal } from '../../../components/ModalScreen';
import { Button, EmptyState, Field, Loading, Row, T } from '../../../components/ui';
import { LoadingIndicator } from '../../../components/LoadingIndicator';
import { errorMessage } from '../../../lib/api';
import { haptics } from '../../../lib/haptics';
import { social, useSocialStatus, useUnsavedCode } from '../../../lib/social';
import type { Attachment, SocialStatus } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { useAction } from '../kit';
import { PhotoField } from './PhotoField';
import { RecoveryCode } from './RecoveryCode';
import { UsernameField } from './UsernameField';
import { canUse, useUsername } from './useUsername';

export function Setup() {
  const status = useSocialStatus();
  // The account turns ready while its code is still on screen.
  const code = useUnsavedCode();
  const [working, setWorking] = useState(false);
  const done = status.state === 'ready' && !code && !working;
  useEffect(() => {
    if (done) router.replace('/people');
  }, [done]);

  return (
    <View style={{ padding: GUTTER }}>
      {code ? (
        <RecoveryCode code={code} />
      ) : status.state === 'setup' ? (
        <NewProfile suggested={status.suggested} onWorking={setWorking} />
      ) : status.state === 'locked' ? (
        <Unlock onWorking={setWorking} />
      ) : status.state === 'off' ? (
        <EmptyState text="Sign in to add friends" action={<Button small variant="secondary" label="Back" onPress={closeModal} />} />
      ) : (
        <Loading />
      )}
    </View>
  );
}

interface StepProps {
  onWorking: (working: boolean) => void;
}

function NewProfile({ suggested, onWorking }: StepProps & { suggested: Extract<SocialStatus, { state: 'setup' }>['suggested'] }) {
  const [name, setName] = useState(suggested.name);
  const [username, setUsername] = useState(suggested.username);
  const [picture, setPicture] = useState<Attachment | null>(null);
  const status = useUsername(username, null);
  const { busy, run } = useAction();
  const create = () =>
    run('create', async () => {
      onWorking(true);
      try {
        await social.createProfile({ username, name: name.trim(), ...(picture ? { avatar: picture } : {}) });
        haptics.success();
      } finally {
        onWorking(false);
      }
    });
  return (
    <View style={{ gap: SPACE.xl }}>
      <PhotoField name={name} uri={picture?.uri ?? suggested.avatarUrl} onPick={setPicture} />
      <Field label="Name" value={name} onChangeText={setName} maxLength={SOCIAL_LIMITS.displayName} autoComplete="name" returnKeyType="next" />
      <UsernameField value={username} onChange={setUsername} status={status} />
      <Button label="Continue" loading={busy === 'create'} disabled={!name.trim() || !canUse(status)} onPress={() => void create()} />
      <T variant="caption" style={{ textAlign: 'center' }}>
        Messages are end-to-end encrypted. Goals stay private.
      </T>
      <T variant="caption" style={{ textAlign: 'center' }}>
        By continuing, you agree not to send spam, harassment, or harmful content. You can block or report anyone from their profile.
      </T>
    </View>
  );
}

type Way = 'choose' | 'device' | 'code';

function Unlock({ onWorking }: StepProps) {
  const [way, setWay] = useState<Way>('choose');
  const { busy, run } = useAction();
  const startOver = () =>
    Alert.alert('Start over?', 'Your old messages can’t be read again, on any device. Friends will see that your security code changed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start over',
        style: 'destructive',
        onPress: () =>
          void run('over', async () => {
            onWorking(true);
            try {
              await social.startOver();
            } finally {
              onWorking(false);
            }
          }),
      },
    ]);

  if (way === 'device') return <ApproveElsewhere onBack={() => setWay('choose')} />;
  if (way === 'code') return <EnterCode onBack={() => setWay('choose')} />;
  return (
    <View style={{ gap: SPACE.md }}>
      <View style={{ gap: SPACE.xs, marginBottom: SPACE.sm }}>
        <T variant="heading">Unlock your messages</T>
        <T muted>This phone doesn’t have your key yet.</T>
      </View>
      <Button label="Approve on another device" onPress={() => setWay('device')} />
      <Button variant="secondary" label="Enter recovery code" onPress={() => setWay('code')} />
      <Button variant="danger" label="Start over" loading={busy === 'over'} onPress={startOver} />
    </View>
  );
}

function ApproveElsewhere({ onBack }: { onBack: () => void }) {
  const { colors, surfaces } = useTheme();
  const [attempt, setAttempt] = useState(0);
  const [link, setLink] = useState<{ checkCode: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let isCurrent = true;
    let cancel: (() => void) | null = null;
    setLink(null);
    setError(null);
    social.startLink().then(
      (next) => {
        if (!isCurrent) return next.cancel();
        cancel = next.cancel;
        setLink(next);
        next.done.then(
          () => isCurrent && haptics.success(),
          (reason: unknown) => {
            if (!isCurrent) return;
            cancel = null;
            haptics.error();
            setError(errorMessage(reason));
          },
        );
      },
      (reason: unknown) => isCurrent && setError(errorMessage(reason)),
    );
    return () => {
      isCurrent = false;
      cancel?.();
    };
  }, [attempt]);

  return (
    <View style={{ gap: SPACE.lg }}>
      <View style={{ gap: SPACE.xs }}>
        <T variant="heading">Check the numbers</T>
        <T muted>On your other device, open your profile in People and approve these.</T>
      </View>
      <View
        style={{
          minHeight: 120,
          alignItems: 'center',
          justifyContent: 'center',
          padding: SPACE.lg,
          borderRadius: RADIUS.lg,
          borderWidth: HAIRLINE,
          borderColor: colors.hairline,
          backgroundColor: surfaces.raised,
        }}
      >
        {error ? (
          <T color={colors.miss} accessibilityRole="alert" style={{ textAlign: 'center' }}>
            {error}
          </T>
        ) : link ? (
          <CheckCode code={link.checkCode} />
        ) : (
          <LoadingIndicator />
        )}
      </View>
      {error ? (
        <Button label="Try again" onPress={() => setAttempt((count) => count + 1)} />
      ) : (
        <Row style={{ gap: SPACE.sm, justifyContent: 'center', minHeight: 48 }}>
          <LoadingIndicator size={22} color={colors.ink2} />
          <T variant="label">Waiting for approval</T>
        </Row>
      )}
      <Button variant="ghost" label="Back" onPress={onBack} />
    </View>
  );
}

/** Thirty digits as two lines of three groups, big enough to compare at arm's length. */
export function CheckCode({ code }: { code: string }) {
  const groups = code.split(' ');
  const { width, fontScale } = useWindowDimensions();
  const columns = width / fontScale >= 350 ? 3 : width / fontScale >= 220 ? 2 : 1;
  return (
    <View accessible accessibilityLabel={code.split('').join(' ')} style={{ gap: SPACE.xs, alignSelf: 'stretch' }}>
      {groups.map((_, index) => index % columns === 0 && (
        <Row key={index} style={{ justifyContent: 'center', gap: SPACE.lg }}>
          {groups.slice(index, index + columns).map((digits, column) => (
            <T key={column} variant="heading" style={{ letterSpacing: 1 }}>{digits}</T>
          ))}
        </Row>
      ))}
    </View>
  );
}

const CODE_LENGTH = 28;
const plainCode = (text: string) => text.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH);

function EnterCode({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('');
  const { busy, run } = useAction();
  const complete = code.length === CODE_LENGTH;
  const submitted = useRef(false);
  const submit = () => {
    if (!complete || submitted.current) return;
    submitted.current = true;
    void run('recover', () => social.recover(code)).then((worked) => {
      submitted.current = false;
      if (worked) haptics.success();
    });
  };
  return (
    <View style={{ gap: SPACE.lg }}>
      <Field
        label="Recovery code"
        value={code.replace(/(.{4})(?=.)/g, '$1-')}
        onChangeText={(text) => setCode(plainCode(text))}
        placeholder="XXXX-XXXX-XXXX"
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="go"
        onSubmitEditing={submit}
        style={{ fontSize: 20, lineHeight: 28, letterSpacing: 1.5 }}
      />
      <T variant="caption">{`${code.length} of ${CODE_LENGTH}`}</T>
      <Button label="Unlock" disabled={!complete} loading={busy === 'recover'} onPress={submit} />
      <Button variant="ghost" label="Back" onPress={onBack} />
    </View>
  );
}
