import { requireOptionalNativeModule } from 'expo';

export const vaultOcr = requireOptionalNativeModule<{
  available(): boolean;
  modelStatus(): ModelStatus;
  select(local: boolean, smart: boolean): void;
  remove(): void;
  download(): Promise<string>;
  generate(prompt: string, jpeg: string | null): Promise<string>;
  blocked(): 'battery' | 'saver' | 'heat' | 'inactive' | 'cooldown' | null;
  cancel(): void;
  scan(jpegBase64: string): Promise<string>;
}>('VaultOcr');

export interface ModelStatus {
  installed: boolean;
  compatible: boolean;
  bytes: number;
  size: number;
  local: boolean;
  smart: boolean;
}
