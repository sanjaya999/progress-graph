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
import { scanPrompt } from '../../lib/localPrompt';
import { localFailure, useLocalModel } from '../assistant/localModel';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { MAX_PHOTOS, TEMPLATES, cleanFields } from '../../lib/vault';
import type { VaultData, VaultItem, VaultKind } from '../../lib/vault';
import { scanReview } from '../../lib/vaultOcr';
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
  const model = useLocalModel();
  const smart = !!model?.installed && model.smart;
  const [basic] = useState(() => vaultOcr?.available() ?? false);
  const canScan = smart || basic;
  const [scanning, setScanning] = useState<string | null>(null);
  const [review, setReview] = useState<{ id: string } & ReturnType<typeof scanReview> | null>(null);
  const scanHint = !vaultOcr
    ? 'Scan unavailable. Install the latest Android APK to get the scanner.'
    : !canScan
      ? 'Standard scanning is unavailable on this chip. Check AI assistant settings for Smart Scan.'
      : scanning
        ? 'Scanning on this phone…'
        : smart
          ? 'Gemma reads the photo on this phone. Check every suggestion before saving.'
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
      const jpeg = uri.slice(uri.indexOf(',') + 1);
      const generated = smart ? await vaultOcr.generate(scanPrompt(template.fields), jpeg) : '';
      if (scanToken.current !== token) return;
      let original = '';
      if (basic) {
        if (smart && vaultOcr.blocked() === 'cooldown') {
          // Respect the native two-second cooldown after Gemma releases the image.
          await new Promise((resolve) => setTimeout(resolve, 2050));
          if (scanToken.current !== token) return;
        }
        try {
          if (!vaultOcr.blocked()) original = await vaultOcr.scan(jpeg);
        } catch (error) {
          if (!generated.trim()) throw error;
        }
      }
      if (scanToken.current !== token) return;
      const result = scanReview(kind, original, generated);
      if (result.original.length || result.generated.length) setReview({ id, ...result });
      else toast('No readable text. Try an upright, well-lit close-up without glare.');
    } catch (failure) {
      if (scanToken.current === token) toast(smart ? localFailure(failure) : 'Couldn’t scan this photo.', { alert: true });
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
                    label={scanning === id ? 'Cancel' : smart ? 'Smart Scan' : 'Scan'}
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
          <ScanReview
            review={review}
            fields={fields}
            onDismiss={() => setReview(null)}
            onAssign={update}
            onFill={() => {
              setFields((current) => current.map((field) => {
                if (field.custom || field.value.trim()) return field;
                const match = review.fields.find(({ label }) => field.label === label);
                return match ? { ...field, value: match.value } : field;
              }));
            }}
          />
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
            <Field autoCorrect={false} value={field.value} onChangeText={(value) => update(index, { value })} placeholder="Value" />
          </View>
        ) : (
          <Field
            key={index}
            autoCorrect={false}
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

function ScanReview({ review, fields, onAssign, onDismiss, onFill }: {
  review: ReturnType<typeof scanReview>;
  fields: Draft[];
  onAssign: (index: number, patch: Partial<Draft>) => void;
  onDismiss: () => void;
  onFill: () => void;
}) {
  const [expanded, setExpanded] = useState(!review.fields.length || !!review.conflicts.length);
  const lines = [...review.original, ...review.generated];
  const [selected, setSelected] = useState<{ index: number; value: string } | null>(null);
  const empty = fields.map((field, index) => ({ ...field, index }))
    .filter((field) => field.label.trim() && !field.value.trim());
  const suggestions = review.fields.filter(({ label }) => empty.some((field) => !field.custom && field.label === label));
  return (
    <View style={{ gap: SPACE.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="label">{suggestions.length ? 'Check against the photo' : 'Scanned text'}</T>
        <IconButton icon={X} label="Dismiss scan" plain onPress={onDismiss} />
      </Row>
      {review.conflicts.length ? (
        <T variant="caption">Different readings for {review.conflicts.join(', ')}. Check the photo and choose the correct text below.</T>
      ) : null}
      {suggestions.map(({ label, value }) => <T key={label}>{label} · {value}</T>)}
      {suggestions.length ? (
        <Button label="Fill empty fields" small onPress={onFill} />
      ) : null}
      {suggestions.length || !expanded ? (
        <Button
          label={expanded ? 'Hide scanned text' : 'Show all scanned text'}
          small
          variant="secondary"
          onPress={() => setExpanded(!expanded)}
        />
      ) : null}
      {expanded ? (
        <>
          <T variant="caption" muted>
            {empty.length ? 'Tap a line, check the text, then choose an empty field.' : 'All fields are filled. Clear a field or add one below to use this text.'}
          </T>
          {lines.map((line, index) => (
            <View key={index}>
              {index === 0 && review.original.length ? <T variant="label">On-device OCR</T> : null}
              {index === review.original.length ? <T variant="label">Gemma</T> : null}
              {selected?.index === index ? (
                <View style={{ gap: SPACE.sm }}>
                  <Field
                    label="Check text"
                    value={selected.value}
                    autoCorrect={false}
                    onChangeText={(value) => setSelected({ index, value })}
                  />
                  <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
                    {empty.map((field) => (
                      <Pill
                        key={field.index}
                        label={field.label}
                        selected={false}
                        disabled={!selected.value.trim()}
                        onPress={() => {
                          onAssign(field.index, { value: selected.value.trim() });
                          setSelected(null);
                          toast('Filled ' + field.label);
                        }}
                      />
                    ))}
                  </Row>
                </View>
              ) : (
                <Pressable accessibilityRole="button" disabled={!empty.length}
                  onPress={() => setSelected({ index, value: line })}
                  style={({ pressed }) => ({ paddingVertical: SPACE.sm, opacity: pressed ? 0.6 : 1 })}>
                  <T>{line}</T>
                </Pressable>
              )}
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}
