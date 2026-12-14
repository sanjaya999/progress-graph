import type { LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { GUTTER } from '../lib/tokens';
import { ListRow, Sheet } from './ui';

/** Open a section in a sheet. The section keeps its own screen-width gutters. */
export function DetailRow({
  title,
  detail,
  icon,
  full,
  children,
}: {
  title: string;
  detail?: string;
  icon?: LucideIcon;
  full?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow title={title} detail={detail} icon={icon} onPress={() => setOpen(true)} />
      {open ? (
        <Sheet visible full={full} title={title} onClose={() => setOpen(false)}>
          <View style={{ marginHorizontal: -GUTTER }}>{children}</View>
        </Sheet>
      ) : null}
    </>
  );
}
