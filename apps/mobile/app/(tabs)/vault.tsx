/** The Vault tab, shown when Vault is switched on in Profile and fits the bar. */
import { Screen } from '../../src/components/Screen';
import { VaultContent } from '../../src/features/vault/VaultContent';

const noop = () => {};

export default function VaultTab() {
  return (
    <Screen title="Vault" refreshing={false} onRefresh={noop}>
      <VaultContent />
    </Screen>
  );
}
