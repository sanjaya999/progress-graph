import { useLocalSearchParams } from 'expo-router';

import { Compare } from '../src/features/social/compare/Compare';
import { Ready } from '../src/features/social/kit';

/** `chat` compares within one chat; without it, every friend who shares a line. */
export default function CompareScreen() {
  const { chat } = useLocalSearchParams<{ chat?: string }>();
  return <Ready>{(me) => <Compare me={me} chatId={chat} />}</Ready>;
}
