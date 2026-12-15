import { httpRequest } from '@/common/adapter/httpBridge';
import type { AudioCapabilities } from '@/common/types/platform/audioTools';

/** Read the active managed Codex installation without starting a model turn. */
export const audioToolsApi = {
  capabilities: (refresh = false): Promise<AudioCapabilities> =>
    httpRequest('GET', `/api/edu/audio/capabilities${refresh ? '?refresh=1' : ''}`),
};
