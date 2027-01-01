/** Rows on their own tone, 3 apart: wrap any rows in it and each gets its corners from its place. */
import { Children } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { rowCorners } from '../lib/rowCorners';
import { useTheme } from '../lib/theme';
import { JOINT, SPACE } from '../lib/tokens';

export function TonalGroup({ children }: { children: ReactNode }) {
  const { surfaces } = useTheme();
  // Nothing and false are left out, so a row that is not there never counts.
  const rows = Children.toArray(children);
  return (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <View key={typeof row === 'object' && 'key' in row ? row.key : index} style={[styles.row, { backgroundColor: surfaces.card }, rowCorners(index, rows.length)]}>
          {row}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginHorizontal: SPACE.lg, gap: JOINT },
  // Presses and ripples end at the row's own corners.
  row: { overflow: 'hidden' },
});
