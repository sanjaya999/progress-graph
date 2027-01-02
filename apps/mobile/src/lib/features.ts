/** What the app can do, by the names the bottom bar and All call it. */
import type { SymbolName } from '../components/MaterialSymbol';
import type { Choice } from './navTabs';

export interface Feature {
  name: string;
  /** Under its icon in the bar, where a long name has no room. */
  short: string;
  icon: SymbolName;
  /** What it does, for somebody who has not switched it on. */
  pitch: string;
}

/** `board` and `reminders` have pages but no tab. */
export const FEATURES: Record<Choice | 'board' | 'reminders', Feature> = {
  gym: { name: 'Gym', short: 'Gym', icon: 'exercise', pitch: 'Plan your week and train one set at a time.' },
  nutrition: { name: 'Nutrition', short: 'Nutrition', icon: 'nutrition', pitch: 'Food, water and weight, with a forecast.' },
  walk: { name: 'Walk', short: 'Walk', icon: 'directionsWalk', pitch: 'Count your steps and record walks on a map.' },
  analytics: { name: 'Analytics', short: 'Analytics', icon: 'leaderboard', pitch: 'See your best days and where you slip.' },
  phone: { name: 'Screen time', short: 'Phone', icon: 'smartphone', pitch: 'See where your time on the phone goes.' },
  messages: { name: 'Chats', short: 'Chats', icon: 'group', pitch: 'Message and call friends, fully encrypted.' },
  board: { name: 'Leaderboard', short: 'Ranks', icon: 'trophy', pitch: 'See who walks the most this week.' },
  vault: { name: 'Vault', short: 'Vault', icon: 'shieldLock', pitch: 'IDs and photos only you can open.' },
  files: { name: 'Documents', short: 'Files', icon: 'folder', pitch: 'Your PDFs and papers, in folders.' },
  chat: { name: 'Assistant', short: 'Assistant', icon: 'chatBubble', pitch: 'Ask questions about your own progress.' },
  reminders: { name: 'Reminders', short: 'Reminders', icon: 'notifications', pitch: 'Get a nudge at the right time.' },
};
