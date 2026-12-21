/**
 * Adding or editing one vault item: a title, its kind's fields, extra fields and up to four photos.
 * Drawn in the vault's own page, not a sheet: a sheet is a separate Android window that
 * the vault's screenshot block does not reach.
 */
import { useFocusEffect } from 'expo-router';
import { ArrowLeft, Camera, Image as ImageIcon, Plus, X } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Platform, Pressable, View } from 'react-native';

import { vaultOcr } from '../../../modules/vault-ocr';
import { Button, Field, IconButton, Pill, Row, T } from '../../components/ui';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { MAX_PHOTOS, TEMPLATES, cleanFields } from '../../lib/vault';
import type { VaultData, VaultItem, VaultKind } from '../../lib/vault';
import { vaultSuggestions } from '../../lib/vaultOcr';
import { addLibraryPhoto, deletePhotos, photo, save } from './store';
import { VaultCamera } from './VaultCamera';
import { VaultPhoto } from './VaultPhoto';

interface Draft {
  label: string;
  value: string;
  /** Added by hand, so its label is editable. */
  custom: boolean;
}

function draftFields(kind: VaultKind, item: VaultItem | null): Draft[] {
  const template = TEMPLATES[kind].fields;
  const existing = item?.fields ?? [];
  const fromTemplate = template.map((label) => ({
    label,
    value: existing.find((f) => f.label === label)?.value ?? '',
    custom: false,
  }));
  const extra = existing.filter((f) => !template.includes(f.label)).map((f) => ({ ...f, custom: true }));
  return [...fromTemplate, ...extra];
}

export function VaultEditor({
  data,
  kind,
  item,
  onDone,
}: {
  data: VaultData;
  kind: VaultKind;
  /** Null for a new item. */
  item: VaultItem | null;
  /** The saved item's id, null once deleted, or undefined when left without saving. */
  onDone: (result: string | null | undefined) => void;
}) {
  const { colors } = useTheme();
  const template = TEMPLATES[kind];
  const [title, setTitle] = useState(item?.title ?? '');
  const [fields, setFields] = useState(() => draftFields(kind, item));
  const [photos, setPhotos] = useState(item?.photos ?? []);
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [canScan] = useState(() => vaultOcr?.available() ?? false);
  const [scanning, setScanning] = useState<string | null>(null);
  const [review, setReview] = useState<{ id: string; fields: VaultItem['fields'] } | null>(null);
  const scanHint = !vaultOcr
    ? 'Scan unavailable. Install the latest Android APK to get the scanner.'
    : !canScan
      ? 'Scan unavailable. This phone’s processor wasn’t recognized as a supported chip.'
      : scanning
        ? 'Scanning on this phone…'
        : photos.length
          ? 'Tap Scan under a photo to review suggestions for empty fields.'
          : 'Add a photo with Camera or Gallery, then tap Scan to autofill.';
  const scanToken = useRef<symbol | null>(null);

  const stopScan = useCallback(() => {
    if (scanToken.current) vaultOcr?.cancel();
    scanToken.current = null;
    setScanning(null);
  }, []);

  useFocusEffect(useCallback(() => {
    if (!canScan) return;
    const listener = AppState.addEventListener('change', (status) => {
      if (status !== 'active') stopScan();
    });
    return () => {
      listener.remove();
      stopScan();
    };
  }, [canScan, stopScan]));

  const scan = async (id: string) => {
    if (!canScan || !vaultOcr || scanToken.current || busy) return;
    const blocked = vaultOcr.blocked();
    if (blocked) {
      toast({
        battery: 'Charge to at least 26% to scan.',
        saver: 'Scanning is paused while Battery Saver is on.',
        heat: 'Let the phone cool down before scanning.',
        inactive: 'Open Vault to scan.',
        cooldown: 'Wait five seconds between scans.',
      }[blocked]);
      return;
    }
    const token = Symbol();
    scanToken.current = token;
    setScanning(id);
    setReview(null);
    try {
      const uri = await photo(id);
      if (scanToken.current !== token) return;
      const text = await vaultOcr.scan(uri.slice(uri.indexOf(',') + 1));
      if (scanToken.current !== token) return;
      const suggestions = vaultSuggestions(kind, text).filter(({ label }) =>
        fields.some((field) => !field.custom && field.label === label && !field.value.trim()));
      if (suggestions.length) setReview({ id, fields: suggestions });
      else toast(text ? 'No matching empty fields found.' : 'Scan unavailable. Check battery, heat and photo clarity, then retry.');
    } catch {
      if (scanToken.current === token) toast('Couldn’t scan this photo.', { alert: true });
    } finally {
      if (scanToken.current === token) {
        scanToken.current = null;
        setScanning(null);
      }
    }
  };
  /** Photos added in this draft, for deleting them if it is abandoned. */
  const addedRef = useRef(added);
  addedRef.current = added;

  const update = (index: number, patch: Partial<Draft>) =>
    setFields((list) => list.map((field, i) => (i === index ? { ...field, ...patch } : field)));

  const addPhotoId = (id: string) => {
    setPhotos((list) => [...list, id]);
    setAdded((list) => [...list, id]);
  };

  const pickFromGallery = async () => {
    try {
      const id = await addLibraryPhoto();
      if (id) addPhotoId(id);
    } catch {
      toast('Couldn’t add this photo.', { alert: true });
    }
  };

  const cancel = useCallback(() => {
    void deletePhotos(addedRef.current);
    onDone(undefined);
  }, [onDone]);

  // Android Back closes the camera, then leaves the draft.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (camera) setCamera(false);
        else cancel();
        return true;
      });
      return () => sub.remove();
    }, [camera, cancel]),
  );

  if (camera) {
    return (
      <VaultCamera
        onClose={() => setCamera(false)}
        onAdded={(id) => {
          addPhotoId(id);
          setCamera(false);
        }}
      />
    );
  }

  const submit = async () => {
    setBusy(true);
    const now = Date.now();
    const next: VaultItem = {
      id: item?.id ?? generateUuid(),
      kind,
      title: title.trim() || template.titles[0],
      fields: cleanFields(fields),
      photos,
      createdAt: item?.createdAt ?? now,
      updatedAt: now,
    };
    const items = item ? data.items.map((i) => (i.id === item.id ? next : i)) : [...data.items, next];
    try {
      await save({ ...data, items });
      await deletePhotos((item?.photos ?? []).filter((id) => !photos.includes(id)));
      haptics.success();
      onDone(next.id);
    } catch {
      setBusy(false);
      toast('Couldn’t save. Try again.', { alert: true });
    }
  };

  const remove = () =>
    Alert.alert(`Delete ${item?.title}?`, 'It can’t be brought back.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await save({
            ...data,
            items: data.items.filter((i) => i.id !== item?.id),
          });
          await deletePhotos([...(item?.photos ?? []), ...added]);
          onDone(null);
        },
      },
    ]);

  return (
    <View
      style={{
        paddingHorizontal: GUTTER,
        paddingBottom: SPACE.xl,
        gap: SPACE.lg,
      }}
    >
      <Row style={{ gap: SPACE.sm, marginLeft: -SPACE.sm, paddingTop: SPACE.xs }}>
        <IconButton icon={ArrowLeft} label="Back" plain onPress={cancel} />
        <T variant="heading" style={{ flex: 1 }}>
          {item ? 'Edit' : `New ${template.label.toLowerCase()}`}
        </T>
      </Row>
      <Field label="Title" value={title} onChangeText={setTitle} placeholder={template.titles[0]} />
      {!item ? (
        <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginTop: -SPACE.sm }}>
          {template.titles.map((suggestion) => (
            <Pill key={suggestion} label={suggestion} selected={title === suggestion} onPress={() => setTitle(suggestion)} />
          ))}
        </Row>
      ) : null}

      <View style={{ gap: SPACE.sm }}>
        <T variant="label">{Platform.OS === 'android' ? 'Photos & autofill' : 'Photos'}</T>
        {Platform.OS === 'android' ? (
          <T variant="caption" color={colors.ink2}>
            {scanHint}
          </T>
        ) : null}
        {photos.length > 0 ? (
          <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
            {photos.map((id) => (
              <View key={id}>
                <VaultPhoto id={id} style={{ width: 96, height: 64, borderRadius: RADIUS.sm }} />
                {canScan ? (
                  <Button
                    label={scanning === id ? 'Cancel' : 'Scan'}
                    small
                    variant="secondary"
                    disabled={busy || (!!scanning && scanning !== id)}
                    onPress={() => scanning === id ? stopScan() : void scan(id)}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove photo"
                  hitSlop={8}
                  onPress={() => {
                    if (scanning === id) stopScan();
                    if (review?.id === id) setReview(null);
                    setPhotos((list) => list.filter((p) => p !== id));
                  }}
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    width: 22,
                    height: 22,
                    borderRadius: RADIUS.pill,
                    backgroundColor: 'rgba(0,0,0,0.6)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={14} color="#FFFFFF" strokeWidth={2.4} />
                </Pressable>
              </View>
            ))}
          </Row>
        ) : null}
        {review ? (
          <View style={{ gap: SPACE.sm }}>
            <T variant="label">Check suggestions against the photo</T>
            {review.fields.map(({ label, value }) => (
              <T key={label}>{label} · {value}</T>
            ))}
            <Row style={{ gap: SPACE.sm }}>
              <Button label="Dismiss" small variant="secondary" onPress={() => setReview(null)} />
              <Button label="Fill empty fields" small onPress={() => {
                setFields((current) => current.map((field) => {
                  if (field.custom || field.value.trim()) return field;
                  const match = review.fields.find(({ label }) => field.label === label);
                  return match ? { ...field, value: match.value } : field;
                }));
                setReview(null);
              }} />
            </Row>
          </View>
        ) : null}
        {photos.length < MAX_PHOTOS ? (
          <Row style={{ gap: SPACE.sm }}>
            <Button variant="secondary" small icon={Camera} disabled={!!scanning} label="Camera" onPress={() => setCamera(true)} />
            <Button variant="secondary" small icon={ImageIcon} disabled={!!scanning} label="Gallery" onPress={pickFromGallery} />
          </Row>
        ) : (
          <T variant="caption" color={colors.ink2}>
            Up to {MAX_PHOTOS} photos
          </T>
        )}
      </View>

      {fields.map((field, index) =>
        field.custom ? (
          <View key={index} style={{ gap: SPACE.sm }}>
            <Row style={{ gap: SPACE.sm }}>
              <View style={{ flex: 1 }}>
                <Field value={field.label} onChangeText={(label) => update(index, { label })} placeholder="Label" />
              </View>
              <IconButton
                icon={X}
                label="Remove field"
                plain
                onPress={() => setFields((list) => list.filter((_, i) => i !== index))}
              />
            </Row>
            <Field value={field.value} onChangeText={(value) => update(index, { value })} placeholder="Value" />
          </View>
        ) : (
          <Field
            key={index}
            label={field.label}
            value={field.value}
            onChangeText={(value) => update(index, { value })}
            multiline={field.label === 'Address' || kind === 'other'}
            keyboardType={/phone/i.test(field.label) ? 'phone-pad' : 'default'}
            autoCapitalize={/number|plate|no\.|policy/i.test(field.label) ? 'characters' : 'sentences'}
            placeholder={/expire|issued|date of/i.test(field.label) ? 'DD/MM/YYYY or YYYY-MM-DD BS' : undefined}
          />
        ),
      )}
      <Button
        variant="secondary"
        icon={Plus}
        label="Add field"
        small
        onPress={() => setFields((list) => [...list, { label: '', value: '', custom: true }])}
        style={{ alignSelf: 'flex-start' }}
      />

      <Row style={{ gap: SPACE.sm, paddingTop: SPACE.sm }}>
        {item ? <Button variant="danger" label="Delete" onPress={remove} style={{ flex: 1 }} /> : null}
        <Button label="Save" disabled={!!scanning} loading={busy} onPress={submit} style={{ flex: 2 }} />
      </Row>
    </View>
  );
}
