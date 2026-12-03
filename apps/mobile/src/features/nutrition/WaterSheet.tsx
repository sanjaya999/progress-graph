import { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Pill, Row, Sheet, T } from '../../components/ui';
import { SPACE } from '../../lib/tokens';
import { MAX_WATER_ML, WATER_PRESETS, parseWaterMl, waterLabel } from '../../lib/water';

/** Any amount of water: a named preset in one tap, or a typed amount such as 20 ml. */
export function WaterSheet({
  visible,
  onAdd,
  onClose,
}: {
  visible: boolean;
  /** The parent adds the water and hides the sheet. */
  onAdd: (amountMl: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const amountMl = parseWaterMl(text);
  const add = (value: number) => {
    setText('');
    onAdd(value);
  };

  return (
    <Sheet
      visible={visible}
      title="Add water"
      onClose={onClose}
      footer={
        <Button
          label={amountMl ? `Add ${waterLabel(amountMl)}` : 'Add water'}
          disabled={!amountMl}
          onPress={() => {
            if (amountMl) add(amountMl);
          }}
        />
      }
    >
      <Row style={{ flexWrap: 'wrap', gap: SPACE.sm }}>
        {WATER_PRESETS.map((preset) => (
          <Pill
            key={preset.name}
            label={`${preset.name} · ${waterLabel(preset.amountMl)}`}
            selected={false}
            onPress={() => add(preset.amountMl)}
          />
        ))}
      </Row>
      <View style={{ gap: SPACE.xs }}>
        <Field
          label="Amount (ml)"
          placeholder="e.g. 20, 150, 330"
          keyboardType="number-pad"
          returnKeyType="done"
          autoFocus
          maxLength={4}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => {
            if (amountMl) add(amountMl);
          }}
        />
        {/* Always rendered so the sheet keeps its height while typing. */}
        <T variant="caption">{text.trim() && !amountMl ? `Enter 1 to ${MAX_WATER_ML.toLocaleString('en-US')} ml` : ' '}</T>
      </View>
    </Sheet>
  );
}
