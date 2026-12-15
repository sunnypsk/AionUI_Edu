import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Message } from '@arco-design/web-react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DroidSettings from '@/renderer/components/settings/SettingsModal/contents/AgentModalContent/DroidSettings';
import { specialistApi } from '@/renderer/services/runtime/specialists';

const auth = vi.hoisted(() => ({ user: { id: 'alice' } }));
vi.mock('@/renderer/hooks/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@arco-design/web-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@arco-design/web-react')>();
  return { ...actual, Message: { ...actual.Message, error: vi.fn() } };
});
vi.mock('@/renderer/services/runtime/specialists', () => ({
  specialistApi: {
    usage: vi.fn(),
    saveUsage: vi.fn(),
    models: vi.fn(),
    account: vi.fn(),
    version: vi.fn(),
    settings: vi.fn(),
  },
}));

const toggle = () => screen.getByRole('switch', { name: 'codex.specialists.usageTitle' });
const panels = () => screen.queryAllByText(/codex\.(specialists\.accountTitle|catalog\.(updateTitle|factoryTitle))/);

describe('Droid opt-in', () => {
  beforeEach(() => {
    auth.user = { id: 'alice' };
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockImplementation((media: string) => ({
      media,
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.mocked(specialistApi.usage).mockResolvedValue({ droidEnabled: false });
    vi.mocked(specialistApi.saveUsage).mockImplementation(async (droidEnabled) => ({ droidEnabled }));
  });
  it('loads no CLI-dependent panels until opted in, then hides them on opt-out', async () => {
    render(<DroidSettings />);
    expect(toggle()).toBeDisabled();
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle()).not.toBeChecked();
    for (const request of [specialistApi.account, specialistApi.models, specialistApi.version, specialistApi.settings])
      expect(request).not.toHaveBeenCalled();
    fireEvent.click(toggle());
    await waitFor(() => expect(panels()).toHaveLength(3));
    expect(specialistApi.saveUsage).toHaveBeenCalledWith(true);
    fireEvent.click(toggle());
    await waitFor(() => expect(panels()).toHaveLength(0));
    expect(specialistApi.saveUsage).toHaveBeenLastCalledWith(false);
  });
  it('never displays another account’s cached opt-in while loading', async () => {
    vi.mocked(specialistApi.usage).mockResolvedValueOnce({ droidEnabled: true });
    const view = render(<DroidSettings />);
    await waitFor(() => expect(toggle()).toBeChecked());
    auth.user = { id: 'bob' };
    view.rerender(<DroidSettings />);
    expect(panels()).toHaveLength(0);
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle()).not.toBeChecked();
  });
  it('does not expose the panels after a failed save', async () => {
    vi.mocked(specialistApi.saveUsage).mockRejectedValueOnce(new Error('offline'));
    render(<DroidSettings />);
    await waitFor(() => expect(toggle()).toBeEnabled());
    fireEvent.click(toggle());
    await waitFor(() => expect(Message.error).toHaveBeenCalledWith('common.saveFailed'));
    expect(toggle()).not.toBeChecked();
    expect(specialistApi.version).not.toHaveBeenCalled();
  });
});
