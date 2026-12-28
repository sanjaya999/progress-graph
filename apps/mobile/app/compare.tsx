import { useLocalSearchParams } from 'expo-router';

import { Compare } from '../src/features/social/compare/Compare';
import { Ready } from '../src/features/social/kit';

/** `chat` compares within one chat; without it, every friend who shares a line, or their steps with `view=steps`. */
export default function CompareScreen() {
  const { chat, view } = useLocalSearchParams<{ chat?: string; view?: string }>();
  return <Ready>{(me) => <Compare me={me} chatId={chat} view={view === 'steps' ? 'steps' : 'progress'} />}</Ready>;
}
