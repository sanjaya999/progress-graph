import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { Button, Sheet, T } from '../../components/ui';
import { dismissNotice } from '../../lib/notifications';
import { social, usePendingLinks, useSocialStatus } from '../../lib/social';
import { nextRequest } from '../../lib/social/linkPrompt';
import { readJson, writeJson } from '../../lib/storage';
import { useCall } from '../calls/call';
import { useVault } from '../vault/store';
import { CheckCode } from './people/Setup';
import { clockTime } from './when';

export function LinkPrompt({ user }: { user: string }) {
  const links = usePendingLinks();
  const status = useSocialStatus();
  const ready = status.state === 'ready' && status.me.id === user;
  const path = usePathname();
  const vault = useVault();
  const { view } = useCall();
  const [active, setActive] = useState(AppState.currentState === 'active');
  // A request may have been answered on another phone while this one slept.
  const [fresh, setFresh] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>();
  const [now, setNow] = useState(Date.now);
  const storage = 'link-dismissed-' + user;
  useEffect(() => {
    void readJson<string[]>(storage).then(ids => setDismissed(ids ?? []), () => setDismissed([]));
    const subscription = AppState.addEventListener('change', state => {
      setNow(Date.now());
      if (state !== 'active') setFresh(false);
      setActive(state === 'active');
    });
    return () => subscription.remove();
  }, [storage]);
  useEffect(() => {
    if (!active || !ready) return;
    void dismissNotice('device-link');
    let current = true;
    const refresh = () => void social.pendingLinks().then(() => {
      if (current) setFresh(true);
    }).catch(() => undefined);
    refresh();
    const timer = setInterval(refresh, links.length ? 5000 : 60000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [active, ready, links.length]);
  useEffect(() => {
    if (!active || !links.length) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, links.length]);
  const link = nextRequest(links, dismissed ?? [], now, {
    active, ready: ready && fresh, call: !!view,
    locked: (path.startsWith('/vault') && vault.status !== 'open') || path === '/signin',
  });
  if (!dismissed || !link) return null;
  function hide(id: string) {
    const ids = [...(dismissed ?? []), id].slice(-20);
    setDismissed(ids);
    void writeJson(storage, ids).catch(() => undefined);
  }
  return <Prompt key={link.id} link={link} dismiss={() => hide(link.id)} />;
}

function Prompt({ link, dismiss }: { link: ReturnType<typeof usePendingLinks>[number]; dismiss: () => void }) {
  const sent = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function answer(yes: boolean) {
    if (sent.current) return;
    sent.current = true;
    setBusy(true);
    try {
      if (yes) await social.approveLink(link.id, link.checkCode);
      else await social.refuseLink(link.id);
    } catch {
      sent.current = false;
      setError(true);
      setBusy(false);
    }
  }
  return (
    <Sheet visible title="Is this you?" onClose={dismiss}>
      <T variant="strong">{link.name || 'A new device'} · {clockTime(link.createdAt)}</T>
      <CheckCode code={link.checkCode} />
      <T>Approve only if your other device shows the same numbers.</T>
      {error ? <T>Could not answer. Try again.</T> : null}
      <Button label="No, refuse" variant="secondary" disabled={busy} onPress={() => void answer(false)} />
      <Button label="Yes, approve" disabled={busy} onPress={() => void answer(true)} />
    </Sheet>
  );
}
