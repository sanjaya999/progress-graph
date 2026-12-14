/** Profile → Vault: the same content as the Vault tab, drawn as a sheet. */
import { ModalScreen } from '../src/components/ModalScreen';
import { VaultContent } from '../src/features/vault/VaultContent';

export default function VaultScreen() {
  return (
    <ModalScreen title="Vault">
      <VaultContent />
    </ModalScreen>
  );
}
