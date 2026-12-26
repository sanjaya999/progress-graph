/** The Walk tab, shown when Walk Tracker is switched on in Profile and fits the bar. */
import { Screen } from '../../src/components/Screen';
import { WalkContent } from '../../src/features/walk/WalkContent';
import { useWalkData } from '../../src/features/walk/useWalkData';

export default function WalkTab() {
  const data = useWalkData();
  return (
    <Screen title="Walk" refreshing={data.refreshing} onRefresh={data.reload}>
      <WalkContent data={data} />
    </Screen>
  );
}
