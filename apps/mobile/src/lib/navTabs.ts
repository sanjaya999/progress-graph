/** Keep the same four destinations for every account, including offline profiles. */
export const BAR_TABS = [
  { name: 'index', title: 'Overview' },
  { name: 'plans', title: 'Plans' },
  { name: 'analytics', title: 'Analytics' },
  { name: 'profile', title: 'Profile' },
] as const;

/** These routes still accept links from widgets, notifications and older builds. */
export const MODULE_ROUTES = ['gym', 'nutrition', 'phone', 'vault', 'files', 'chat'] as const;

type ModuleName = (typeof MODULE_ROUTES)[number];

/** Applies to both Profile shortcuts and Manage modules, including disabled modules. */
export function profileGroups({ android, online }: { android: boolean; online: boolean }) {
  const groups: Array<{ title: string; modules: ModuleName[] }> = [
    { title: 'Health & fitness', modules: ['gym', 'nutrition'] },
  ];
  if (android) groups.push({ title: 'Digital wellbeing', modules: ['phone'] });
  groups.push({ title: 'Personal', modules: online ? ['vault', 'files'] : ['vault'] });
  if (online) groups.push({ title: 'Assistant', modules: ['chat'] });
  return groups;
}
