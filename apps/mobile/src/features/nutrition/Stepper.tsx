import { Minus, Plus } from 'lucide-react-native';

import { IconButton, Row, T } from '../../components/ui';
import { formatAmount } from '../../lib/format';
import { haptics } from '../../lib/haptics';

/** Servings in quarter steps. */
export function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const step = (direction: 1 | -1) => {
    haptics.select();
    // Whole-serving jumps get coarse above 2; fine control stays below it.
    const size = value + direction * 0.25 > 2 ? 0.5 : 0.25;
    onChange(Math.min(50, Math.max(0.25, value + direction * size)));
  };
  return (
    <Row style={{ gap: 10 }}>
      <IconButton icon={Minus} label="Fewer servings" size={36} onPress={() => step(-1)} />
      <T variant="strong" style={{ minWidth: 40, textAlign: 'center' }}>
        {formatAmount(value)}
      </T>
      <IconButton icon={Plus} label="More servings" size={36} onPress={() => step(1)} />
    </Row>
  );
}
