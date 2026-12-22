import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { vaultOcr } from '../../../modules/vault-ocr';

export const readModel = () => vaultOcr?.modelStatus();

export function useLocalModel() {
  const [model, setModel] = useState(readModel);
  useFocusEffect(useCallback(() => { setModel(readModel()); }, []));
  return model;
}

export function localFailure(error: unknown) {
  const code = (error as { code?: string })?.code;
  switch (code) {
    case 'storage': return 'Free at least 3.1 GB before downloading.';
    case 'integrity': return 'The file failed verification and was removed. Download it again.';
    case 'memory': return 'Not enough free memory. Close other apps before trying again.';
    case 'cooldown': return 'Wait a few seconds between requests.';
    case 'saver': return 'Local AI is paused during Battery Saver.';
    case 'heat': return 'Let your phone cool down before trying again.';
    case 'battery': return 'Charge to at least 26% to use local AI.';
    case 'stopped': return 'Stopped to protect battery, temperature or the time limit. Try a shorter request.';
    case 'busy': return 'Another local task is running. Wait for it to finish.';
    default: return 'Local AI couldn’t finish. Try a shorter request or check the model in Settings.';
  }
}
