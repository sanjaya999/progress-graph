/** Friends and messages in Profile. Nothing shows offline. */
import type { SocialProfile } from '@progress-graph/core';
import { router } from 'expo-router';

import { Divider, ListRow, Section } from '../../components/ui';
import { useSocialStatus } from '../../lib/social';
import { GUTTER } from '../../lib/tokens';
import { PersonRow } from './people/PersonRow';
import { PrivacyRows } from './people/MyProfile';

export function SocialProfileSection() {
  const status = useSocialStatus();
  if (status.state === 'off' || status.state === 'loading') return null;
  return (
    <>
      <Divider />
      <Section title="Friends">
        {status.state === 'ready' ? (
          <Mine me={status.me} />
        ) : (
          <ListRow
            title={status.state === 'setup' ? 'Add your friends' : 'Unlock your messages'}
            detail={status.state === 'setup' ? 'Chat, call and compare weeks' : undefined}
            onPress={() => router.push('/social-setup')}
          />
        )}
      </Section>
    </>
  );
}

function Mine({ me }: { me: SocialProfile }) {
  return (
    <>
      <PersonRow person={me} onPress={() => router.push('/people/me')} />
      <Divider inset={GUTTER} />
      <ListRow title="People" onPress={() => router.push('/people')} />
      <Divider inset={GUTTER} />
      <PrivacyRows me={me} />
    </>
  );
}
