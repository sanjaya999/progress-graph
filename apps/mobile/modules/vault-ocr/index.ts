import { requireOptionalNativeModule } from 'expo';

export const vaultOcr = requireOptionalNativeModule<{
  available(): boolean;
  blocked(): 'battery' | 'saver' | 'heat' | 'inactive' | 'cooldown' | null;
  cancel(): void;
  scan(jpegBase64: string): Promise<string>;
}>('VaultOcr');
