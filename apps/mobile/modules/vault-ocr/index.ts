import { requireOptionalNativeModule } from 'expo';

export const vaultOcr = requireOptionalNativeModule<{
  available(): boolean;
  cancel(): void;
  scan(jpegBase64: string): Promise<string>;
}>('VaultOcr');
