/** Adding and taking back water for a day, shared by Today and Nutrition. Works offline. */
import { errorMessage } from '../../lib/api';
import type { NutritionDay, ServerWaterLog } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import type { Resource } from '../../lib/hooks';
import { outbox } from '../../lib/sync';
import { generateUuid } from '../../lib/uuid';
import { withEntries } from './shared';

const withoutWater = (id: string) => (current: NutritionDay) =>
  withEntries(current, { waterLogs: current.waterLogs.filter((log) => log.id !== id) });
const withWater = (log: ServerWaterLog) => (current: NutritionDay) =>
  withEntries(current, { waterLogs: [...current.waterLogs.filter((other) => other.id !== log.id), log] });

/**
 * Both directions update the screen first and leave the server to the outbox, which
 * sends them in order and cancels an add that an undo catches before it was sent.
 */
export function useWater(day: Resource<NutritionDay>, dateKey: string) {
  const last = day.data?.waterLogs.at(-1);

  const addWater = async (amountMl: number) => {
    haptics.tap();
    const log: ServerWaterLog = { id: generateUuid(), dateKey, amountMl };
    day.mutate(withWater(log));
    try {
      await outbox.enqueue({ kind: 'water.add', ...log });
    } catch (error) {
      // Not stored, so it must not look saved.
      day.mutate(withoutWater(log.id));
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  const undoWater = async () => {
    if (!last) return;
    haptics.tap();
    day.mutate(withoutWater(last.id));
    try {
      await outbox.enqueue({ kind: 'water.remove', id: last.id, dateKey: last.dateKey, amountMl: last.amountMl });
    } catch (error) {
      day.mutate(withWater(last));
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  return { last, addWater, undoWater };
}
