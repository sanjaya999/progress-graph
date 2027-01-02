import type { Cadence, NutritionTarget } from '@progress-graph/core';
import { Check, ChevronRight } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';

import { ScreenTime } from '../../modules/screen-time';
import { WalkTracker } from '../../modules/walk-tracker';
import { TimeWheelPicker } from '../components/TimeWheelPicker';
import { Button, Field, Row, T } from '../components/ui';
import { api } from '../lib/api';
import type { AutoRule, SourceDraft } from '../lib/autoGoals';
import { haptics } from '../lib/haptics';
import { formatClock, formatDuration } from '../lib/screenTime';
import { useTheme } from '../lib/theme';
import { CONTROL, SPACE } from '../lib/tokens';
import { useWalkStore } from '../lib/walk/store';

const labels = {
  manual: 'Manual',
  workout: 'Workout logged',
  protein: 'Protein',
  calories: 'Calories',
  waterMl: 'Water',
  weight: 'Weight logged',
  steps: 'Steps',
  walkKm: 'Walk distance',
  walkMin: 'Walk minutes',
  screen: 'Screen time',
  sleep: 'Sleep',
  bedtime: 'Phone down by',
};
const heads: Partial<Record<AutoRule['source']['kind'], string>> = { workout: 'workouts', weight: 'weigh-ins', bedtime: 'bedtime', walkKm: 'walks', walkMin: 'walks' };
/** "From steps", for a goal that checks itself. */
export const sourceWords = ({ source: { kind } }: Pick<AutoRule, 'source'>) => `From ${heads[kind] ?? labels[kind].toLowerCase()}`;
const units = { protein: 'g', calories: 'kcal', waterMl: 'ml', sleep: 'h', steps: 'steps', walkKm: 'km', walkMin: 'min' };
const phoneKinds = ['screen', 'sleep', 'bedtime'];
const walkKinds = ['steps', 'walkKm', 'walkMin'];
const kinds = Object.keys(labels) as SourceDraft['kind'][];

function sourceLabel({ source }: AutoRule) {
  const label = labels[source.kind];
  switch (source.kind) {
    case 'bedtime': {
      const [hour, minute] = source.time.split(':').map(Number);
      return `${label} ${formatClock(new Date(2000, 0, 1, hour, minute).getTime())}`;
    }
    case 'sleep':
      return `Sleep ≥ ${source.hours} h`;
    case 'screen': {
      const limit = ScreenTime.getDailyLimit();
      return limit ? `Screen time < ${formatDuration(limit)}` : 'Screen time · Limit off';
    }
    case 'protein':
    case 'calories':
    case 'waterMl':
    case 'steps':
      return source.target
        ? `${label} ${source.kind === 'calories' ? '≤' : '≥'} ${source.target} ${units[source.kind]}`
        : `${label} target`;
    case 'walkKm':
      return `Walk ≥ ${source.target} km`;
    case 'walkMin':
      return `Walk ≥ ${source.target} min`;
    default:
      return label;
  }
}

export function AutoGoalRow({ rule, onPress }: { rule: AutoRule | null; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <Row style={{ gap: SPACE.sm, minHeight: CONTROL.iconButton }}>
        <View style={{ flex: 1 }}>
          <T variant="strong">Checks itself from</T>
          <T variant="caption">
            {rule ? sourceLabel(rule) : labels.manual}
            {rule && rule.days > 1 ? ` · ${rule.days} days` : ''}
          </T>
        </View>
        <ChevronRight size={18} color={colors.ink2} />
      </Row>
    </Pressable>
  );
}

export function AutoGoalPicker({ draft, cadence, onChange }: {
  draft: SourceDraft;
  cadence: Cadence;
  onChange: (next: SourceDraft) => void;
}) {
  const { colors } = useTheme();
  const { settings: walkSettings } = useWalkStore();
  const [target, setTarget] = useState<NutritionTarget>();
  const [access, setAccess] = useState(ScreenTime.hasAccess);
  const { kind } = draft;
  const limit = ScreenTime.getDailyLimit();
  const phone = phoneKinds.includes(kind);
  useEffect(() => {
    api.nutrition.target().then(({ target: value }) => setTarget(value)).catch(() => {});
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAccess(ScreenTime.hasAccess());
    });
    return () => listener.remove();
  }, []);

  return (
    <>
      <View accessibilityRole="radiogroup">
        {kinds
          .filter((key) => (ScreenTime.available || !phoneKinds.includes(key)) && (WalkTracker.available || !walkKinds.includes(key)))
          .map((key) => (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: key === kind }}
              onPress={() => {
                if (key === kind) return;
                haptics.select();
                const defaultAmount = key === 'sleep' ? '7' : key === 'walkKm' ? '3' : key === 'walkMin' ? '30' : '';
                onChange({ ...draft, kind: key, amount: defaultAmount });
              }}
              style={({ pressed }) => ({
                minHeight: CONTROL.iconButton, flexDirection: 'row', alignItems: 'center', opacity: pressed ? 0.6 : 1,
              })}
            >
              <T style={{ flex: 1 }}>{labels[key]}</T>
              {key === kind ? <Check color={colors.ink} size={18} /> : null}
            </Pressable>
          ))}
      </View>
      {kind === 'protein' || kind === 'calories' || kind === 'waterMl' || kind === 'sleep' || kind === 'steps' || kind === 'walkKm' || kind === 'walkMin' ? (
        <Field
          label={`${labels[kind]} ${kind === 'calories' ? '≤' : '≥'} (${units[kind]})`}
          value={draft.amount}
          placeholder={
            kind === 'sleep'
              ? '7'
              : kind === 'steps'
                ? `Daily target · ${walkSettings.dailyStepTarget}`
                : kind === 'walkKm'
                  ? '3'
                  : kind === 'walkMin'
                    ? '30'
                    : target
                      ? `Daily target · ${target[kind]}`
                      : 'Daily target'
          }
          keyboardType="decimal-pad"
          onChangeText={(amount) => onChange({ ...draft, amount })}
        />
      ) : null}
      {kind === 'bedtime' ? <TimeWheelPicker value={draft.time} onChange={(time) => onChange({ ...draft, time })} /> : null}
      {kind === 'screen' ? (
        <T variant="label">{limit ? `Under ${formatDuration(limit)} · Daily limit` : 'Set a daily limit in Screen time'}</T>
      ) : null}
      {kind === 'sleep' || kind === 'bedtime' ? <T variant="caption">Phone estimate · Wake date</T> : null}
      {phone && !access ? (
        <Button small variant="secondary" label="Allow usage access" onPress={ScreenTime.openAccessSettings} />
      ) : null}
      {kind !== 'manual' && cadence !== 'daily' ? (
        <Field
          label={cadence === 'weekly' ? 'Days per week' : 'Days per month'}
          value={draft.days}
          keyboardType="number-pad"
          maxLength={2}
          onChangeText={(days) => onChange({ ...draft, days })}
        />
      ) : null}
    </>
  );
}
