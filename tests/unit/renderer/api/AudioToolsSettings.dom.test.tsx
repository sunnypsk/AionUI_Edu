import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AudioToolsSettings from '@/renderer/components/settings/SettingsModal/contents/AudioToolsSettings';
import { audioToolsApi } from '@/renderer/components/settings/SettingsModal/contents/AudioToolsSettings/api';

const auth = vi.hoisted(() => ({ user: { id: 'alice' } }));
vi.mock('@/renderer/hooks/context/AuthContext', () => ({ useAuth: () => auth }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/renderer/components/settings/SettingsModal/contents/AudioToolsSettings/api', () => ({
  audioToolsApi: { capabilities: vi.fn() },
}));
const show = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <AudioToolsSettings />
    </SWRConfig>
  );
describe('Codex audio status', () => {
  const ready = { available: true };
  const report = { tools: ready, render: ready, tts: ready, uploadMaxBytes: 123, transcription: ready };
  beforeEach(() => {
    vi.resetAllMocks();
  });
  it('shows the fixed model without credential controls and can recheck login', async () => {
    vi.mocked(audioToolsApi.capabilities)
      .mockResolvedValueOnce({ ...report, transcription: { available: false, reason: 'AUDIO_CODEX_LOGIN_REQUIRED' } })
      .mockResolvedValue(report);
    show();
    expect(await screen.findByText('messages.listening.errors.keyRequired')).toBeTruthy();
    expect(screen.getByText(/gpt-6.3-astra/)).toBeTruthy();
    expect(document.querySelector('input')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'settings.audioTools.refresh' }));
    await waitFor(() => expect(screen.getByText('settings.audioTools.ready')).toBeTruthy());
  });
  it('reports failed status requests', async () => {
    vi.mocked(audioToolsApi.capabilities).mockRejectedValue(new Error('offline'));
    show();
    expect(await screen.findByText('settings.audioTools.loadFailed')).toBeTruthy();
  });
});
