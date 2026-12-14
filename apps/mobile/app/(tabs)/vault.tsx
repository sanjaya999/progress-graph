/** Keep /vault available to existing links. */
import { Screen } from '../../src/components/Screen';
import { VaultContent } from '../../src/features/vault/VaultContent';

export default function VaultTab() {
  return (
    <Screen title="Vault">
      <VaultContent />
    </Screen>
  );
}
