/** The daily step target and the body weight, each in a sheet. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Field, Row, Sheet, T } from '../../../components/ui';
import { todayKey } from '../../../lib/format';
import { haptics, toast } from '../../../lib/haptics';
import { outbox } from '../../../lib/sync';
import { useTheme } from '../../../lib/theme';
import { CONTROL, RADIUS, SPACE } from '../../../lib/tokens';
import { updateWalkSettings } from '../../../lib/walk/store';

export function TargetSheet({ visible, target, onClose }: { visible: boolean; target: number; onClose: () => void }) {
  const { surfaces } = useTheme();
  const [input, setInput] = useState(String(target));
  useEffect(() => {
    if (visible) setInput(String(target));
  }, [visible, target]);

  const save = async () => {
    const value = Math.round(Number(input.replace(/[^\d]/g, '')));
    if (!(value >= 500 && value <= 100_000)) {
      toast('Enter a daily target between 500 and 100,000 steps', { alert: true });
      return;
    }
    await updateWalkSettings({ dailyStepTarget: value });
    haptics.success();
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Daily step target">
      <View style={{ gap: SPACE.lg }}>
        <Field label="Steps per day" value={input} keyboardType="number-pad" onChangeText={setInput} placeholder="8000" />
        <Row style={{ gap: SPACE.sm }}>
          {[6000, 8000, 10000, 12000].map((preset) => (
            <Pressable
              key={preset}
              accessibilityRole="button"
              onPress={() => setInput(String(preset))}
              style={{ flex: 1, minHeight: CONTROL.buttonSmall, borderRadius: RADIUS.pill, backgroundColor: surfaces.sunken, alignItems: 'center', justifyContent: 'center' }}
            >
              <T variant="caption" muted={false} style={{ fontWeight: '600' }}>
                {(preset / 1000).toFixed(0)}k
              </T>
            </Pressable>
          ))}
        </Row>
        <Button label="Save target" onPress={() => void save()} />
      </View>
    </Sheet>
  );
}

export function WeightSheet({ visible, onClose, onSaved }: { visible: boolean; onClose: () => void; onSaved: (weightKg: number) => void }) {
  const [input, setInput] = useState('');
  const save = async () => {
    const value = Number(input.trim().replace(',', '.'));
    if (!(value >= 25 && value <= 350)) {
      toast('Enter weight in kg between 25 and 350', { alert: true });
      return;
    }
    await outbox.enqueue({ kind: 'weight.save', dateKey: todayKey(), weightKg: value });
    await updateWalkSettings({ lastKnownWeightKg: value }).catch(() => {});
    onSaved(value);
    haptics.success();
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Your weight">
      <View style={{ gap: SPACE.lg }}>
        <T variant="caption">Used to estimate calories. Saved to your weight log.</T>
        <Field label="Weight (kg)" value={input} keyboardType="decimal-pad" onChangeText={setInput} placeholder="70" />
        <Button label="Save weight" onPress={() => void save()} />
      </View>
    </Sheet>
  );
}
