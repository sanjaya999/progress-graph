import { View } from 'react-native';

import { T } from '../../components/ui';

/** Half-width headline figure; place inside a wrapping row. */
export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ width: '50%', gap: 2, paddingVertical: 10 }}>
      <T variant="title" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T variant="caption">{label}</T>
    </View>
  );
}
