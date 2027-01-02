import { addDays, parseDateKey } from '@progress-graph/core';
import type { Collection } from '@progress-graph/core';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Button, Field, PillRow, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';
import { scheduleWidgetRefresh } from '../../widgets/refreshWidgets';
import { COLLECTION_COLORS, collectionColor } from './shared';

const SPRINTS = [7, 20, 30, 90].map((days) => ({ value: String(days), label: `${days} days` }));

/** Turns typed digits into YYYY-MM-DD. */
function formatDateInput(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)].filter(Boolean).join('-');
}

function isDateKey(value: string): boolean {
  try {
    parseDateKey(value);
    return true;
  } catch {
    return false;
  }
}

/** Asks first: deleting keeps the goals, which simply leave the collection. */
export function confirmDeleteCollection(collection: Collection, onDeleted: () => void): void {
  Alert.alert(`Delete ${collection.name}?`, 'Its goals and their history are kept, outside any collection.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: () =>
        api.collections
          .remove(collection.id)
          .then(() => {
            haptics.success();
            toast('Collection deleted');
            scheduleWidgetRefresh();
            onDeleted();
          })
          .catch((error) => Alert.alert('Couldn’t delete', errorMessage(error))),
    },
  ]);
}

/** Create or edit a collection. Mount it only while open. */
export function CollectionEditor({
  collection,
  today,
  onClose,
  onSaved,
  onDeleted,
}: {
  collection?: Collection;
  today: string;
  onClose: () => void;
  onSaved: (saved: Collection) => void;
  onDeleted?: () => void;
}) {
  const { colors } = useTheme();
  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [color, setColor] = useState(collection?.color ?? COLLECTION_COLORS[0]);
  const [startDate, setStartDate] = useState(collection?.startDate ?? '');
  const [targetDate, setTargetDate] = useState(collection?.targetDate ?? '');
  const [busy, setBusy] = useState(false);

  const length = SPRINTS.find(
    (sprint) => isDateKey(startDate) && targetDate === addDays(startDate, Number(sprint.value) - 1),
  )?.value;

  const save = async () => {
    if (!name.trim()) return Alert.alert('Name the collection', 'A name is required.');
    if ([startDate, targetDate].some((date) => date && !isDateKey(date))) {
      return Alert.alert('Check the dates', 'Use YYYY-MM-DD, for example 2026-03-15.');
    }
    if (startDate && targetDate && targetDate < startDate) {
      return Alert.alert('Check the dates', 'The target date must be on or after the start date.');
    }
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        description: description.trim() || null,
        color,
        startDate: startDate || null,
        targetDate: targetDate || null,
      };
      const { collection: saved } = collection
        ? await api.collections.update(collection.id, body)
        : await api.collections.create(body);
      haptics.success();
      toast(collection ? 'Collection updated' : 'Collection created');
      scheduleWidgetRefresh();
      onSaved(saved);
      onClose();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // A color that is no longer offered stays there for the collection that has it.
  const swatches = [...new Set([...COLLECTION_COLORS, collection?.color ?? color, color])];

  return (
    <Sheet
      visible
      title={collection ? 'Edit collection' : 'New collection'}
      onClose={onClose}
      footer={<Button label={collection ? 'Save changes' : 'Create collection'} onPress={save} loading={busy} />}
    >
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="30-day reading sprint" />
      <Field
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        multiline
      />
      <View style={{ gap: 8 }}>
        <T variant="label">Color</T>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {swatches.map((swatch, index) => {
            const selected = swatch === color;
            return (
              <Pressable
                key={swatch}
                accessibilityRole="radio"
                accessibilityLabel={`Color ${index + 1}`}
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  haptics.select();
                  setColor(swatch);
                }}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1.5,
                  borderColor: selected ? colors.ink : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{ width: 22, height: 22, borderRadius: RADIUS.pill, backgroundColor: collectionColor(swatch, colors) }}
                />
              </Pressable>
            );
          })}
        </Row>
      </View>

      <View style={{ gap: 8 }}>
        <T variant="label">Sprint (optional)</T>
        <PillRow
          inset={0}
          options={SPRINTS}
          value={length ?? ''}
          onChange={(days) => {
            const start = isDateKey(startDate) ? startDate : today;
            setStartDate(start);
            setTargetDate(addDays(start, Number(days) - 1));
          }}
        />
        <Row style={{ gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field
              label="Start date"
              value={startDate}
              onChangeText={(value) => setStartDate(formatDateInput(value))}
              keyboardType="number-pad"
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label="Target date"
              value={targetDate}
              onChangeText={(value) => setTargetDate(formatDateInput(value))}
              keyboardType="number-pad"
              placeholder="YYYY-MM-DD"
              maxLength={10}
            />
          </View>
        </Row>
        {startDate || targetDate ? (
          <Button
            small
            variant="ghost"
            label="Clear dates"
            onPress={() => {
              setStartDate('');
              setTargetDate('');
            }}
          />
        ) : null}
      </View>

      {collection && onDeleted ? (
        <Button
          variant="danger"
          label="Delete collection"
          disabled={busy}
          onPress={() =>
            confirmDeleteCollection(collection, () => {
              onClose();
              onDeleted();
            })
          }
        />
      ) : null}
    </Sheet>
  );
}
