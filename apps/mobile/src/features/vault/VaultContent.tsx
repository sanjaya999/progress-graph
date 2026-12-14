/**
 * Everything under the Vault title: the lock, the list, one item's page and the editor.
 * Shared by the Vault tab and Profile → Vault, which each own the frame.
 */
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import * as ScreenCapture from 'expo-screen-capture';
import type { LucideIcon } from 'lucide-react-native';
import {
  ArrowLeft,
  Car,
  Contact,
  Copy,
  FileText,
  HeartPulse,
  IdCard,
  Lock,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  StickyNote,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, TextInput, View, useWindowDimensions } from 'react-native';

import { Button, Divider, Field, IconButton, ListRow, Row, Sheet, T } from '../../components/ui';
import { toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import {
  KINDS,
  TEMPLATES,
  bsAdSuffix,
  copyText,
  dueSoon,
  expiries,
  expiryText,
  formatBsField,
  groups,
  isPhoneLabel,
  parseVaultDate,
  search,
  shortDate,
  subtitle,
  watermarkText,
} from '../../lib/vault';
import type { VaultData, VaultItem, VaultKind } from '../../lib/vault';
import { clearShared, copy, sharePdf } from './share';
import { getVault, lock, save, unlock, useVault } from './store';
import { VaultEditor } from './VaultEditor';
import { VaultInfoButton } from './VaultInfo';
import { VaultPhoto } from './VaultPhoto';

export const KIND_ICONS: Record<VaultKind, LucideIcon> = {
  id: IdCard,
  vehicle: Car,
  contact: Contact,
  medical: HeartPulse,
  other: StickyNote,
};

type Editing = { kind: VaultKind; item: VaultItem | null } | null;

export function VaultContent() {
  const state = useVault();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [choosing, setChoosing] = useState(false);

  const locked = state.status !== 'open';
  useEffect(() => {
    if (!locked) return;
    setOpen(null);
    setEditing(null);
    void clearShared();
  }, [locked]);

  // Opening the screen asks for the phone's lock straight away; Lock and a relock wait for Unlock.
  useFocusEffect(
    useCallback(() => {
      if (getVault().status === 'locked') void unlock();
    }, []),
  );

  // No screenshots, screen recording or recent-apps preview while the vault is on screen.
  // Everything sensitive is drawn in this window: sheets are separate windows the block misses.
  useFocusEffect(
    useCallback(() => {
      void ScreenCapture.preventScreenCaptureAsync('vault').catch(() => {});
      return () => void ScreenCapture.allowScreenCaptureAsync('vault').catch(() => {});
    }, []),
  );

  // Android Back leaves an item's page before it leaves the screen.
  useFocusEffect(
    useCallback(() => {
      if (!open) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setOpen(null);
        return true;
      });
      return () => sub.remove();
    }, [open]),
  );

  if (state.status !== 'open') return <Locked error={state.status === 'locked' ? state.error : undefined} />;
  const { data } = state;
  const item = open ? data.items.find((i) => i.id === open) : undefined;

  if (editing) {
    return (
      <VaultEditor
        key={editing.item?.id ?? editing.kind}
        data={data}
        kind={editing.kind}
        item={editing.item}
        onDone={(result) => {
          setEditing(null);
          if (result !== undefined) setOpen(result);
        }}
      />
    );
  }

  return (
    <>
      {item ? (
        <ItemPage data={data} item={item} onBack={() => setOpen(null)} onEdit={() => setEditing({ kind: item.kind, item })} />
      ) : (
        <VaultList data={data} onOpen={setOpen} onAdd={(kind) => (kind ? setEditing({ kind, item: null }) : setChoosing(true))} />
      )}
      <Sheet visible={choosing} title="Add" onClose={() => setChoosing(false)} scroll={false}>
        <View style={{ paddingBottom: SPACE.md }}>
          {KINDS.map((kind) => (
            <ListRow
              key={kind}
              icon={KIND_ICONS[kind]}
              title={TEMPLATES[kind].label}
              onPress={() => {
                setChoosing(false);
                setEditing({ kind, item: null });
              }}
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}

function Locked({ error }: { error?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: SPACE.md, paddingTop: 72, paddingHorizontal: GUTTER }}>
      <Lock size={36} color={colors.ink} strokeWidth={1.6} />
      <T variant="heading">Vault is locked</T>
      <T variant="label" style={{ textAlign: 'center' }}>
        {error ?? 'Encrypted on this phone'}
      </T>
      <Button label="Unlock" onPress={() => void unlock()} style={{ marginTop: SPACE.md, alignSelf: 'stretch' }} />
      <VaultInfoButton />
    </View>
  );
}

function VaultList({
  data,
  onOpen,
  onAdd,
}: {
  data: VaultData;
  onOpen: (id: string) => void;
  onAdd: (kind?: VaultKind) => void;
}) {
  const { colors, surfaces } = useTheme();
  const [query, setQuery] = useState('');
  const [sharing, setSharing] = useState(false);
  const now = useMemo(() => new Date(), []);
  const shown = useMemo(() => search(data.items, query), [data.items, query]);
  const due = useMemo(() => (query ? [] : dueSoon(data.items, now)), [data.items, now, query]);
  const emergency = data.items.filter((i) => i.kind === 'contact' || i.kind === 'medical');

  if (!data.items.length) {
    return (
      <View style={{ paddingTop: SPACE.md }}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingBottom: SPACE.sm }}>
          <T variant="label">Encrypted on this phone</T>
          <VaultInfoButton />
        </Row>
        {KINDS.slice(0, 4).map((kind) => (
          <ListRow key={kind} icon={KIND_ICONS[kind]} title={`Add ${TEMPLATES[kind].label.toLowerCase()}`} onPress={() => onAdd(kind)} />
        ))}
      </View>
    );
  }

  const shareEmergency = async () => {
    setSharing(true);
    try {
      await sharePdf(emergency, 'Emergency info', data.watermark);
    } catch {
      toast('Couldn’t make the PDF.', { alert: true });
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={{ paddingBottom: SPACE.xl }}>
      <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingTop: SPACE.sm, paddingBottom: SPACE.md }}>
        <Row
          style={{
            flex: 1,
            gap: SPACE.sm,
            height: CONTROL.iconButton,
            paddingHorizontal: SPACE.md,
            borderRadius: RADIUS.pill,
            backgroundColor: surfaces.sunken,
          }}
        >
          <Search size={16} color={colors.ink2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor={colors.ink3}
            style={{ flex: 1, color: colors.ink, fontSize: 15, paddingVertical: 0 }}
          />
        </Row>
        <IconButton icon={Plus} label="Add" onPress={() => onAdd()} />
        <IconButton icon={Lock} label="Lock vault" onPress={lock} />
        <VaultInfoButton />
      </Row>

      {due.length ? (
        <View style={{ paddingBottom: SPACE.sm }}>
          {due.map((e) => (
            <Pressable
              key={`${e.item.id}:${e.label}`}
              onPress={() => onOpen(e.item.id)}
              android_ripple={{ color: colors.hairline }}
              style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}
            >
              <Row style={{ gap: SPACE.sm }}>
                <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: e.days < 0 ? colors.miss : colors.semi }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row style={{ gap: SPACE.sm }}>
                    <T numberOfLines={1} style={{ flex: 1 }}>
                      {[e.item.title, e.label.replace(/\s*expires?$/i, '')].filter(Boolean).join(' · ')}
                    </T>
                    <T variant="label" color={e.days < 0 ? colors.miss : undefined}>
                      {expiryText(e.days)}
                    </T>
                  </Row>
                  {e.calendar === 'bs' ? <T variant="caption">{formatBsField(e.value, e.date)}</T> : null}
                </View>
              </Row>
            </Pressable>
          ))}
        </View>
      ) : null}

      {groups(shown).map((group) => (
        <View key={group.kind}>
          <T variant="label" style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, paddingBottom: SPACE.xs }}>
            {TEMPLATES[group.kind].plural}
          </T>
          {group.items.map((item) => (
            <ListRow
              key={item.id}
              icon={KIND_ICONS[item.kind]}
              title={item.title}
              detail={subtitle(item) || undefined}
              onPress={() => onOpen(item.id)}
            />
          ))}
        </View>
      ))}
      {!shown.length ? (
        <T muted style={{ textAlign: 'center', paddingTop: SPACE.xxl }}>
          Nothing matches
        </T>
      ) : null}

      {emergency.length > 0 && !query ? (
        <>
          <Divider inset={GUTTER} />
          <ListRow
            icon={FileText}
            title="Emergency PDF"
            detail="Contacts and medical, one file"
            onPress={shareEmergency}
            right={sharing ? <T variant="label">…</T> : <Share2 size={20} color={colors.ink2} />}
          />
        </>
      ) : null}
    </View>
  );
}

function ItemPage({
  data,
  item,
  onBack,
  onEdit,
}: {
  data: VaultData;
  item: VaultItem;
  onBack: () => void;
  onEdit: () => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [sharing, setSharing] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [markOpen, setMarkOpen] = useState(false);
  const [mark, setMark] = useState(data.watermark);
  const expiry = useMemo(() => expiries([item], new Date())[0], [item]);
  const photoWidth = item.photos.length > 1 ? (width - GUTTER * 2 - SPACE.sm) / 2 : width - GUTTER * 2;

  // Android Back closes a photo before it leaves the item.
  useFocusEffect(
    useCallback(() => {
      if (!viewing) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setViewing(null);
        return true;
      });
      return () => sub.remove();
    }, [viewing]),
  );

  if (viewing) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close photo"
        onPress={() => setViewing(null)}
        style={{ backgroundColor: '#000000', paddingVertical: SPACE.lg }}
      >
        <VaultPhoto id={viewing} contain style={{ width, height: width * 1.4 }} />
      </Pressable>
    );
  }

  const share = async () => {
    setSharing(true);
    try {
      await sharePdf([item], item.title, data.watermark);
    } catch {
      toast('Couldn’t make the PDF.', { alert: true });
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={{ paddingBottom: SPACE.xl }}>
      <Row style={{ paddingHorizontal: GUTTER - SPACE.sm, paddingTop: SPACE.xs, justifyContent: 'space-between' }}>
        <IconButton icon={ArrowLeft} label="Back" plain onPress={onBack} />
        <IconButton icon={Pencil} label="Edit" plain onPress={onEdit} />
      </Row>
      <View style={{ paddingHorizontal: GUTTER, gap: 2, paddingBottom: SPACE.lg }}>
        <T variant="label">{TEMPLATES[item.kind].label}</T>
        <T variant="title" numberOfLines={2}>
          {item.title}
        </T>
        {expiry ? (
          <T variant="label" color={expiry.days < 0 ? colors.miss : undefined}>
            {expiry.calendar === 'bs' ? `${expiryText(expiry.days)} · ${shortDate(expiry.date)}` : expiryText(expiry.days)}
          </T>
        ) : null}
      </View>

      {item.photos.length ? (
        <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingBottom: SPACE.lg, flexWrap: 'wrap' }}>
          {item.photos.map((id) => (
            <Pressable key={id} onPress={() => setViewing(id)} accessibilityRole="imagebutton" accessibilityLabel="View photo">
              <VaultPhoto id={id} style={{ width: photoWidth, height: photoWidth * 0.63, borderRadius: RADIUS.md }} />
            </Pressable>
          ))}
        </Row>
      ) : null}

      <Divider />
      {item.fields.map((field, index) => {
        const parsed = parseVaultDate(field.value);
        const adSuffix = parsed?.calendar === 'bs' ? bsAdSuffix(field.value, parsed.date) : null;
        return (
          <View key={index}>
            <Pressable
              onPress={() => void copy(field.value, field.label)}
              android_ripple={{ color: colors.hairline }}
              accessibilityHint="Copies the value"
              style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}
            >
              <Row style={{ gap: SPACE.md }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="label">{field.label}</T>
                  <T variant="strong" selectable style={{ fontSize: 17, lineHeight: 23 }}>
                    {field.value}
                    {adSuffix ? (
                      <T variant="label" color={colors.ink2}>
                        {adSuffix}
                      </T>
                    ) : null}
                  </T>
                </View>
                {isPhoneLabel(field.label) ? (
                  <IconButton icon={Phone} label={`Call ${field.value}`} size={36} onPress={() => void Linking.openURL(`tel:${field.value.replace(/[^\d+]/g, '')}`)} />
                ) : null}
                <Copy size={18} color={colors.ink2} />
              </Row>
            </Pressable>
            <Divider inset={GUTTER} />
          </View>
        );
      })}

      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xl, gap: SPACE.sm }}>
        <Row style={{ gap: SPACE.sm }}>
          <Button icon={Share2} label="Share PDF" loading={sharing} onPress={share} style={{ flex: 1 }} />
          <Button variant="secondary" icon={Copy} label="Copy all" onPress={() => void copy(copyText(item), 'Details')} style={{ flex: 1 }} />
        </Row>
        <Pressable onPress={() => setMarkOpen(true)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center', paddingTop: SPACE.sm }}>
          <T variant="caption">
            Watermark: {watermarkText(data.watermark, new Date())} <T variant="caption" color={colors.ink} style={{ textDecorationLine: 'underline' }}>Edit</T>
          </T>
        </Pressable>
      </View>

      <Sheet
        visible={markOpen}
        title="Watermark"
        onClose={() => setMarkOpen(false)}
        footer={
          <Button
            label="Save"
            onPress={() => {
              void save({ ...data, watermark: mark.trim() });
              setMarkOpen(false);
            }}
          />
        }
      >
        <Field value={mark} onChangeText={setMark} placeholder="Copy" autoFocus maxLength={60} />
        <T variant="caption">Printed across every page with the date: {watermarkText(mark, new Date())}</T>
      </Sheet>
    </View>
  );
}
