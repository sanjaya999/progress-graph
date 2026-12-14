/** Adding or editing one vault item: a title, its kind's fields, extra fields and up to four photos. */
import { Camera, Image as ImageIcon, Plus, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Button, Field, IconButton, Pill, Row, Sheet, T } from '../../components/ui';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { MAX_PHOTOS, TEMPLATES, cleanFields } from '../../lib/vault';
import type { VaultData, VaultItem, VaultKind } from '../../lib/vault';
import { addLibraryPhoto, deletePhotos, save } from './store';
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
  const fromTemplate = template.map((label) => ({ label, value: existing.find((f) => f.label === label)?.value ?? '', custom: false }));
  const extra = existing.filter((f) => !template.includes(f.label)).map((f) => ({ ...f, custom: true }));
  return [...fromTemplate, ...extra];
}

export function VaultEditor({
  data,
  kind,
  item,
  onClose,
  onSaved,
}: {
  data: VaultData;
  kind: VaultKind;
  /** Null for a new item. */
  item: VaultItem | null;
  onClose: () => void;
  onSaved: (id: string | null) => void;
}) {
  const { colors } = useTheme();
  const template = TEMPLATES[kind];
  const [visible, setVisible] = useState(true);
  const [title, setTitle] = useState(item?.title ?? '');
  const [fields, setFields] = useState(() => draftFields(kind, item));
  const [photos, setPhotos] = useState(item?.photos ?? []);
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** Undefined until saved or deleted: the saved item's id, or null once deleted. */
  const result = useRef<string | null | undefined>(undefined);

  const update = (index: number, patch: Partial<Draft>) =>
    setFields((list) => list.map((field, i) => (i === index ? { ...field, ...patch } : field)));

  const [camera, setCamera] = useState(false);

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

  const finish = (saved: string | null) => {
    result.current = saved;
    setVisible(false);
  };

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
      finish(next.id);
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
          await save({ ...data, items: data.items.filter((i) => i.id !== item?.id) });
          await deletePhotos([...(item?.photos ?? []), ...added]);
          finish(null);
        },
      },
    ]);

  return (
    <Sheet
      visible={visible}
      full
      title={item ? 'Edit' : `New ${template.label.toLowerCase()}`}
      onClose={() => {
        // Photos added and then abandoned are deleted with the draft.
        if (result.current === undefined) void deletePhotos(added);
        else onSaved(result.current);
        onClose();
      }}
      footer={
        <Row style={{ gap: SPACE.sm }}>
          {item ? <Button variant="danger" label="Delete" onPress={remove} style={{ flex: 1 }} /> : null}
          <Button label="Save" loading={busy} onPress={submit} style={{ flex: 2 }} />
        </Row>
      }
    >
      <Field label="Title" value={title} onChangeText={setTitle} placeholder={template.titles[0]} />
      {!item ? (
        <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginTop: -SPACE.sm }}>
          {template.titles.map((suggestion) => (
            <Pill key={suggestion} label={suggestion} selected={title === suggestion} onPress={() => setTitle(suggestion)} />
          ))}
        </Row>
      ) : null}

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
            placeholder={/expire|issued|date of/i.test(field.label) ? 'DD/MM/YYYY' : undefined}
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

      <View style={{ gap: SPACE.sm }}>
        <T variant="label">Photos</T>
        <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
          {photos.map((id) => (
            <View key={id}>
              <VaultPhoto id={id} style={{ width: 96, height: 64, borderRadius: RADIUS.sm }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                hitSlop={8}
                onPress={() => setPhotos((list) => list.filter((p) => p !== id))}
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
        {photos.length < MAX_PHOTOS ? (
          <Row style={{ gap: SPACE.sm }}>
            <Button variant="secondary" small icon={Camera} label="Camera" onPress={() => setCamera(true)} />
            <Button variant="secondary" small icon={ImageIcon} label="Gallery" onPress={pickFromGallery} />
          </Row>
        ) : (
          <T variant="caption" color={colors.ink2}>
            Up to {MAX_PHOTOS} photos
          </T>
        )}
      </View>
      {camera ? <VaultCamera onClose={() => setCamera(false)} onAdded={addPhotoId} /> : null}
    </Sheet>
  );
}
