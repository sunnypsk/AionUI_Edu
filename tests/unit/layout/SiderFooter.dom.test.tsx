/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import SiderFooter from '@/renderer/components/layout/Sider/SiderFooter';

afterEach(() => cleanup());

describe('SiderFooter', () => {
  it('keeps the back label untruncated and hides logout until the account menu opens', async () => {
    const logout = vi.fn();
    render(
      <SiderFooter
        isMobile={false}
        isSettings
        theme='light'
        siderTooltipProps={{}}
        onSettingsClick={vi.fn()}
        onThemeToggle={vi.fn()}
        showLogout
        onLogoutClick={logout}
      />
    );
    const back = screen.getByText('common.back');
    expect(back.className).not.toContain('truncate');
    expect(back.parentElement?.className).toContain('shrink-0');
    expect(screen.queryByText('settings.googleLogout')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'settings.webui.accountInfo' }));
    expect(logout).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('settings.googleLogout'));
    expect(logout).toHaveBeenCalledOnce();
  });
});
