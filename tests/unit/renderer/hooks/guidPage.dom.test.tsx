/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { setHomeBackground } from '@/renderer/utils/theme/homeBackground';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayoutContext } from '@/renderer/hooks/context/LayoutContext';

const {
  pinnedChats,
  modelSelectionMock,
  agentSelectionMock,
  locationMock,
  guidInputMock,
  capturedGuidActionRowProps,
  capturedAssistantSelectionAreaProps,
  capturedGuidInputCardProps,
  capturedGuidSendDeps,
  resolveGuidAssistantDefaultsMock,
  sendMock,
  navigateMock,
  runtimeEnvironment,
} = vi.hoisted(() => ({
  modelSelectionMock: {
    modelList: [],
    isGoogleAuth: false,
    current_model: undefined,
    setCurrentModel: vi.fn(),
    resetCurrentModel: vi.fn(),
  },
  agentSelectionMock: {
    selectedAssistantId: 'bare-aionrs',
    selectedAssistant: {
      id: 'bare-aionrs',
      source: 'generated',
      name: 'Aion CLI',
      name_i18n: {},
      description_i18n: {},
      enabled: true,
      sort_order: 10,
      preset_agent_type: 'aionrs',
      enabled_skills: [],
      custom_skill_names: [],
      disabled_builtin_skills: [],
      context_i18n: {},
      prompts: [],
      prompts_i18n: {},
      models: [],
      agent_status: 'online',
      team_selectable: true,
      deletable: false,
    },
    assistants: [
      {
        id: 'bare-aionrs',
        source: 'generated',
        name: 'Aion CLI',
        name_i18n: {},
        description_i18n: {},
        enabled: true,
        sort_order: 10,
        preset_agent_type: 'aionrs',
        enabled_skills: [],
        custom_skill_names: [],
        disabled_builtin_skills: [],
        context_i18n: {},
        prompts: [],
        prompts_i18n: {},
        models: [],
        agent_status: 'online',
        team_selectable: true,
        deletable: false,
      },
    ],
    selectedAssistantBackend: 'aionrs',
    selectedAssistantAvailable: true,
    selectedMode: 'default',
    setSelectedMode: vi.fn(),
    selectedAcpModel: null,
    setSelectedAcpModel: vi.fn(),
    currentAcpCachedModelInfo: null,
    defaultAssistantId: 'bare-aionrs',
    setSelectedAssistantId: vi.fn(),
  },
  guidInputMock: {
    input: '',
    setInput: vi.fn(),
    files: [],
    setFiles: vi.fn(),
    dir: '',
    setDir: vi.fn(),
    loading: false,
    setLoading: vi.fn(),
    isInputFocused: false,
    isFileDragging: false,
    dragHandlers: {},
    onPaste: vi.fn(),
    handleTextareaFocus: vi.fn(),
    handleTextareaBlur: vi.fn(),
    handleFilesUploaded: vi.fn(),
    handleRemoveFile: vi.fn(),
  },
  locationMock: {
    state: null as unknown,
    key: 'guid-location',
    pathname: '/guid',
    search: '',
    hash: '',
  },
  capturedGuidActionRowProps: [] as Array<Record<string, unknown>>,
  capturedAssistantSelectionAreaProps: [] as Array<Record<string, unknown>>,
  pinnedChats: [] as Array<{ id: string; name: string; modified_at: number }>,
  capturedGuidInputCardProps: [] as Array<Record<string, unknown>>,
  capturedGuidSendDeps: [] as Array<Record<string, unknown>>,
  resolveGuidAssistantDefaultsMock: vi.fn(() => ({
    disabledBuiltinSkillIds: [],
    skillIds: [],
    mcpIds: [],
  })),
  sendMock: {
    handleSend: vi.fn(),
    sendMessageHandler: vi.fn(),
    isButtonDisabled: false,
  },
  navigateMock: vi.fn(),
  runtimeEnvironment: { isDesktop: true },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; [key: string]: unknown }) => options?.defaultValue || key,
    i18n: { language: 'en-US' },
  }),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateMock,
  useLocation: () => locationMock,
  useNavigationType: () => 'PUSH',
}));

vi.mock('@/renderer/pages/guid/components/AsciiBackground', () => ({
  default: () => <div data-testid='ascii-background' />,
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    dialog: { showOpen: { invoke: vi.fn().mockResolvedValue([]) } },
    fs: {
      listAvailableSkills: { invoke: vi.fn().mockResolvedValue([]) },
    },
  },
}));

vi.mock('@/renderer/hooks/mcp/catalog', () => ({
  ensureBackendMcpCatalog: vi.fn().mockResolvedValue({ allServers: [] }),
}));

vi.mock('@/renderer/hooks/chat/useInputFocusRing', () => ({
  useInputFocusRing: () => ({
    activeBorderColor: '#000',
    inactiveBorderColor: '#ccc',
    activeShadow: 'none',
  }),
}));

vi.mock('@/renderer/pages/guid/hooks/useGuidModelSelection', () => ({
  useGuidModelSelection: () => modelSelectionMock,
}));

const useGuidAssistantSelectionMock = vi.fn(() => agentSelectionMock);

vi.mock('@/renderer/pages/guid/hooks/useGuidAssistantSelection', () => ({
  useGuidAssistantSelection: (...args: unknown[]) => useGuidAssistantSelectionMock(...args),
  resolveAssistantSelectionKey: vi.fn(),
  pickDefaultAssistantSelectionKey: vi.fn(),
}));

vi.mock('@/renderer/pages/guid/hooks/useGuidInput', () => ({
  useGuidInput: () => guidInputMock,
}));

vi.mock('@/renderer/pages/guid/hooks/useGuidSend', () => ({
  resolveGuidModel: () => ({ model: 'test-codex' }),
  useGuidSend: (deps: Record<string, unknown>) => {
    capturedGuidSendDeps.push(deps);
    return sendMock;
  },
}));

vi.mock('@/renderer/pages/guid/hooks/useTypewriterPlaceholder', () => ({
  useTypewriterPlaceholder: () => '',
}));

vi.mock('@/renderer/pages/guid/components/AssistantSelectionArea', () => ({
  default: (props: Record<string, unknown>) => {
    capturedAssistantSelectionAreaProps.push(props);
    return <div data-testid='assistant-selection-area' />;
  },
}));

vi.mock('@/renderer/pages/guid/components/GuidActionRow', () => ({
  default: (props: Record<string, unknown>) => {
    capturedGuidActionRowProps.push(props);
    return <div data-testid='guid-action-row' />;
  },
}));

vi.mock('@/renderer/pages/guid/components/GuidInputCard', async (importOriginal) => {
  const { default: GuidInputCard } =
    await importOriginal<typeof import('@/renderer/pages/guid/components/GuidInputCard')>();
  return {
    default: (props: React.ComponentProps<typeof GuidInputCard>) => {
      capturedGuidInputCardProps.push(props);
      return <GuidInputCard {...props} />;
    },
  };
});

vi.mock('@/renderer/pages/guid/components/GuidModelSelector', () => ({
  default: () => <div data-testid='guid-model-selector' />,
}));

vi.mock('@/renderer/components/chat/SpeechInputButton', () => ({
  default: () => null,
}));

vi.mock('@/renderer/hooks/system/useLiveTranscriptInsertion', () => ({
  useLiveTranscriptInsertion: () => ({ handleLiveTranscript: vi.fn() }),
}));

vi.mock('@/renderer/hooks/system/useSpeechInput', () => ({
  appendSpeechTranscript: (prev: string, next: string) => `${prev}${next}`,
}));

vi.mock('@/renderer/utils/platform', () => ({
  isElectronDesktop: () => runtimeEnvironment.isDesktop,
  openExternalUrl: vi.fn(),
  resolveExtensionAssetUrl: vi.fn(),
  resolveBackendAssetUrl: vi.fn((path: string) => path),
}));

vi.mock('@/renderer/pages/guid/utils/assistantDefaults', () => ({
  resolveGuidAssistantDefaults: (...args: unknown[]) => resolveGuidAssistantDefaultsMock(...args),
}));

const swrMock = vi.hoisted(() => ({
  useSWRMock: vi.fn(),
}));

const assistantDetailFixture = {
  prompts: {
    recommended: [],
    recommended_i18n: {
      'en-US': [
        'Create a three-page financial dashboard with profit, revenue mix, and conditional formatting highlights',
      ],
    },
  },
  defaults: {
    model: { mode: 'auto' },
    permission: { mode: 'auto' },
    skills: { mode: 'auto', value: [] },
    mcps: { mode: 'auto', value: [] },
  },
  preferences: {
    last_model_id: null,
    last_permission_value: null,
    last_skill_ids: [],
    last_disabled_builtin_skill_ids: [],
    last_mcp_ids: [],
  },
};

vi.mock('swr', async () => {
  const actual = await vi.importActual<typeof import('swr')>('swr');
  return {
    ...actual,
    default: swrMock.useSWRMock,
    mutate: vi.fn(),
  };
});

vi.mock('@/renderer/hooks/context/ConversationHistoryContext', () => ({
  useConversationHistoryContext: () => ({ groupedHistory: { pinnedConversations: pinnedChats, timelineSections: [] } }),
}));

import GuidPage from '@/renderer/pages/guid/GuidPage';

const guidInputCardProps = {
  input: 'Existing Guid draft\nCreate with /cron in AionUi',
  onInputChange: vi.fn(),
  onEnterPress: vi.fn(),
  onKeyDownIntercept: vi.fn(() => false),
  onPaste: vi.fn(),
  onFocus: vi.fn(),
  onBlur: vi.fn(),
  placeholder: 'Message',
  isInputActive: false,
  isFileDragging: false,
  activeBorderColor: 'var(--color-primary-6)',
  inactiveBorderColor: 'var(--color-border-2)',
  activeShadow: 'none',
  dragHandlers: {},
  files: [],
  onRemoveFile: vi.fn(),
  actionRow: null,
  workspaceDir: '',
  onSelectWorkspace: vi.fn(),
  onClearWorkspace: vi.fn(),
};

describe('GuidPage', () => {
  beforeEach(() => {
    runtimeEnvironment.isDesktop = true;
    locationMock.state = null;
    locationMock.key = 'guid-location';
    navigateMock.mockReset();
    pinnedChats.length = 0;
    swrMock.useSWRMock.mockReturnValue({ data: null });
    capturedGuidActionRowProps.length = 0;
    capturedAssistantSelectionAreaProps.length = 0;
    capturedGuidInputCardProps.length = 0;
    capturedGuidSendDeps.length = 0;
    useGuidAssistantSelectionMock.mockClear();
    resolveGuidAssistantDefaultsMock.mockReturnValue({
      disabledBuiltinSkillIds: [],
      skillIds: [],
      mcpIds: [],
    });
    modelSelectionMock.modelList = [];
    modelSelectionMock.setCurrentModel.mockReset();
    modelSelectionMock.resetCurrentModel.mockReset();
    agentSelectionMock.currentAgentModeOptions = [];
    agentSelectionMock.currentAcpCachedModelInfo = null;
    agentSelectionMock.selectedAssistantBackend = 'aionrs';
    agentSelectionMock.setSelectedAcpModel.mockReset();
    agentSelectionMock.setSelectedMode.mockReset();
    agentSelectionMock.assistants = [
      {
        id: 'bare-aionrs',
        source: 'generated',
        name: 'Aion CLI',
        name_i18n: {},
        description_i18n: {},
        enabled: true,
        sort_order: 10,
        preset_agent_type: 'aionrs',
        enabled_skills: [],
        custom_skill_names: [],
        disabled_builtin_skills: [],
        context_i18n: {},
        prompts: [],
        prompts_i18n: {},
        models: [],
        agent_status: 'online',
        team_selectable: true,
        deletable: false,
      },
    ];
  });

  it('attaches an audio studio project and sends with the folder the host reports for it', () => {
    runtimeEnvironment.isDesktop = false;
    locationMock.state = { studioProject: { id: 'p1', title: '第一課' } };
    swrMock.useSWRMock.mockImplementation((key: string | null) =>
      key === 'studio.projects'
        ? { data: [{ id: 'p1', title: '第一課', workspace: '/data/audio-projects/u/p1' }] }
        : { data: null }
    );
    render(<GuidPage />);
    expect(screen.getByText('messages.studio.chat.attached')).toBeInTheDocument();
    expect(capturedGuidSendDeps.at(-1)).toMatchObject({
      studioWorkspace: '/data/audio-projects/u/p1',
      studioPending: false,
    });
  });

  it('keeps sending blocked when the attached studio project is gone', () => {
    locationMock.state = { studioProject: { id: 'gone', title: 'Old' } };
    swrMock.useSWRMock.mockImplementation((key: string | null) =>
      key === 'studio.projects' ? { data: [] } : { data: null }
    );
    render(<GuidPage />);
    expect(screen.getByText('messages.studio.chat.missing')).toBeInTheDocument();
    expect(capturedGuidSendDeps.at(-1)).toMatchObject({ studioWorkspace: undefined, studioPending: true });
  });

  it('keeps the existing replace contract for ordinary Guid prefills', () => {
    locationMock.state = { prefillPrompt: 'Replace with this prompt' };
    guidInputMock.setInput.mockClear();
    guidInputMock.setFiles.mockClear();
    guidInputMock.setDir.mockClear();

    render(<GuidPage />);

    expect(guidInputMock.setInput).toHaveBeenCalledWith('Replace with this prompt');
    expect(guidInputMock.setFiles).toHaveBeenCalledWith([]);
    expect(guidInputMock.setDir).toHaveBeenCalledWith('');
    expect(capturedGuidInputCardProps.at(-1)?.focusRequestKey).toBeUndefined();
  });

  it('keeps replacing attachments supplied by an ordinary Guid prefill', () => {
    locationMock.state = {
      prefillPrompt: 'Replace prompt and attachments',
      prefillFiles: ['/tmp/one.png', '/tmp/two.png'],
    };
    guidInputMock.setFiles.mockClear();

    render(<GuidPage />);

    // Prefill attachments carry no source tag → seeded as `upload` refs.
    expect(guidInputMock.setFiles).toHaveBeenCalledWith([
      { kind: 'upload', path: '/tmp/one.png' },
      { kind: 'upload', path: '/tmp/two.png' },
    ]);
  });

  it('appends a draft-preserving prefill without clearing attachments or workspace', () => {
    locationMock.state = {
      prefillPrompt: 'Create with /cron in AionUi',
      preservePrefillDraft: true,
      focusPrefill: true,
      returnTo: 'conversation-sidebar',
    };
    guidInputMock.setInput.mockClear();
    guidInputMock.setFiles.mockClear();
    guidInputMock.setDir.mockClear();

    const { rerender, unmount } = render(<GuidPage />);

    const inputUpdater = guidInputMock.setInput.mock.calls[0]?.[0];
    expect(inputUpdater).toBeTypeOf('function');
    expect(inputUpdater('Existing Guid draft')).toBe('Existing Guid draft\nCreate with /cron in AionUi');
    expect(guidInputMock.setFiles).not.toHaveBeenCalled();
    expect(guidInputMock.setDir).not.toHaveBeenCalled();
    expect(capturedGuidInputCardProps.at(-1)?.focusRequestKey).toBe('guid-location');
    expect(navigateMock).toHaveBeenCalledWith('/guid', {
      replace: true,
      state: { returnTo: 'conversation-sidebar' },
    });

    locationMock.state = { returnTo: 'conversation-sidebar' };
    locationMock.key = 'guid-location-replaced';
    rerender(<GuidPage />);
    expect(guidInputMock.setInput).toHaveBeenCalledOnce();
    expect(guidInputMock.setDir).not.toHaveBeenCalled();

    unmount();
    guidInputMock.setInput.mockClear();
    render(<GuidPage />);
    expect(guidInputMock.setInput).toHaveBeenCalledWith('');
    expect(guidInputMock.setInput.mock.calls.some(([value]) => typeof value === 'function')).toBe(false);
  });

  it('removes a consumed preserved prefill even when no other navigation state remains', () => {
    locationMock.state = {
      prefillPrompt: 'Create with /cron in AionUi',
      preservePrefillDraft: true,
      focusPrefill: true,
    };

    render(<GuidPage />);

    expect(navigateMock).toHaveBeenCalledWith('/guid', { replace: true, state: null });
  });

  it('keeps a generic conversation heading and omits assistant-detail chrome on the home page', () => {
    render(<GuidPage />);

    expect(screen.queryByLabelText('common.back')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Assistant Details')).not.toBeInTheDocument();
    expect(screen.getByText('conversation.welcome.title')).toBeInTheDocument();
    expect(screen.queryByTestId('assistant-selection-area')).not.toBeInTheDocument();
    const latestGuidActionRowProps = capturedGuidActionRowProps.at(-1);
    const latestGuidInputCardProps = capturedGuidInputCardProps.at(-1);

    expect(capturedAssistantSelectionAreaProps).toHaveLength(0);
    expect(capturedGuidActionRowProps.length).toBeGreaterThan(0);
    expect(latestGuidActionRowProps).not.toHaveProperty('hidePresetTag');
    expect(latestGuidActionRowProps).not.toHaveProperty('is_presetAgent');
    expect(latestGuidActionRowProps).not.toHaveProperty('selectedAgent');
    expect(latestGuidActionRowProps).not.toHaveProperty('selectedAgentInfo');
    expect(latestGuidActionRowProps).not.toHaveProperty('onClosePresetTag');
    expect(capturedGuidInputCardProps.length).toBeGreaterThan(0);
    expect(latestGuidInputCardProps).not.toHaveProperty('mentionOpen');
    expect(latestGuidInputCardProps).not.toHaveProperty('mentionSelectorBadge');
    expect(latestGuidInputCardProps).not.toHaveProperty('mentionDropdown');
  });

  it('can turn off the background while keeping the composer available', () => {
    render(<GuidPage />);
    expect(screen.getByTestId('ascii-background')).toBeInTheDocument();
    act(() => setHomeBackground(false));
    expect(screen.queryByTestId('ascii-background')).toBeNull();
    expect(screen.getByTestId('guid-input')).toBeInTheDocument();
    act(() => setHomeBackground(true));
    expect(screen.getByTestId('ascii-background')).toBeInTheDocument();
  });

  it('orders recent chats by activity and keeps the list collapsible', () => {
    for (const n of [1, 4, 2, 3]) pinnedChats.push({ id: String(n), name: 'Chat ' + n, modified_at: n });
    render(<GuidPage />);
    expect(screen.getAllByTitle(/^Chat /).map((row) => row.title)).toEqual(['Chat 4', 'Chat 3', 'Chat 2']);
    const toggle = screen.getByRole('button', { name: 'conversation.history.recents' });
    fireEvent.click(toggle);
    expect(screen.queryByTitle('Chat 4')).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTitle('Chat 4'));
    expect(navigateMock).toHaveBeenCalledWith('/conversation/4');
  });

  it('appends a lesson starter to a draft and links to the studio without submitting', () => {
    runtimeEnvironment.isDesktop = false;
    render(<GuidPage />);
    expect(screen.queryByText('conversation.history.recents')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'conversation.welcome.lesson' }));
    const update = guidInputMock.setInput.mock.calls.at(-1)?.[0];
    expect(update('draft')).toBe('draft\nconversation.welcome.lessonPrompt');
    expect(capturedGuidInputCardProps.at(-1)?.focusRequestKey).toBeTruthy();
    fireEvent.change(screen.getByTestId('guid-input'), { target: { value: 'Edited draft' } });
    expect(capturedGuidInputCardProps.at(-1)?.focusRequestKey).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'messages.studio.nav' }));
    expect(navigateMock).toHaveBeenCalledWith('/audio');
  });

  it('ignores legacy selectedAgentKey navigation state when preselecting an assistant', () => {
    locationMock.state = {
      selectedAgentKey: 'bare:claude',
    };

    render(<GuidPage />);

    expect(useGuidAssistantSelectionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        preselectAssistantId: undefined,
      })
    );
  });

  it('omits example prompts even when the assistant provides recommendations', () => {
    agentSelectionMock.assistants = [
      {
        id: 'bare-aionrs',
        source: 'generated',
        name: 'Aion CLI',
        name_i18n: {},
        description_i18n: {},
        enabled: true,
        sort_order: 10,
        preset_agent_type: 'aionrs',
        enabled_skills: [],
        custom_skill_names: [],
        disabled_builtin_skills: [],
        context_i18n: {},
        prompts: [],
        prompts_i18n: {
          'en-US': [
            'Create a three-page financial dashboard with profit, revenue mix, and conditional formatting highlights',
          ],
        },
        models: [],
        agent_status: 'online',
        team_selectable: true,
        deletable: false,
      },
    ];

    swrMock.useSWRMock.mockImplementation((key: string | null) => {
      if (key?.startsWith('guid.assistant.detail.')) {
        return {
          data: assistantDetailFixture,
        };
      }
      return { data: null };
    });

    render(<GuidPage />);

    expect(screen.queryByText('Try these example prompts:')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Create a three-page financial dashboard with profit/i })
    ).not.toBeInTheDocument();
  });

  it('omits fallback instruction prompts when the selected assistant has no recommendations', () => {
    render(<GuidPage />);

    expect(screen.queryByRole('button', { name: 'guid.defaultPrompts.understand' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'guid.defaultPrompts.cleanup' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'guid.defaultPrompts.create' })).not.toBeInTheDocument();
  });

  it('does not seed skill defaults from the assistant list while detail is loading', async () => {
    agentSelectionMock.assistants = [
      {
        id: 'bare-aionrs',
        source: 'generated',
        name: 'Aion CLI',
        name_i18n: {},
        description_i18n: {},
        enabled: true,
        sort_order: 10,
        preset_agent_type: 'aionrs',
        enabled_skills: ['stale-list-skill'],
        custom_skill_names: [],
        disabled_builtin_skills: ['stale-disabled-builtin'],
        context_i18n: {},
        prompts: [],
        prompts_i18n: {},
        models: [],
        agent_status: 'online',
        team_selectable: true,
        deletable: false,
      },
    ];
    swrMock.useSWRMock.mockReturnValue({ data: null });

    render(<GuidPage />);

    await vi.waitFor(() => {
      const latestDeps = capturedGuidSendDeps.at(-1);
      expect(latestDeps).toMatchObject({
        guidEnabledSkills: undefined,
        guidDisabledBuiltinSkills: undefined,
      });
    });
  });

  it('does not override Settings with historical assistant model preferences', () => {
    swrMock.useSWRMock.mockReturnValue({ data: assistantDetailFixture });
    resolveGuidAssistantDefaultsMock.mockReturnValue({
      modelId: 'old-assistant-model',
      disabledBuiltinSkillIds: [],
      skillIds: [],
      mcpIds: [],
    });
    render(<GuidPage />);
    expect(modelSelectionMock.setCurrentModel).not.toHaveBeenCalled();
    expect(agentSelectionMock.setSelectedAcpModel).not.toHaveBeenCalled();
  });

  it('does not expose inline model or reasoning controls in the composer', () => {
    render(<GuidPage />);
    const actionRow = capturedGuidActionRowProps.at(-1);
    expect(actionRow).not.toHaveProperty('modelSelectorNode');
    expect(actionRow).not.toHaveProperty('setSelectedAcpModel');
    expect(actionRow).not.toHaveProperty('onThoughtLevelSelect');
  });

  describe('home composer keyboard handling', () => {
    beforeEach(() => {
      runtimeEnvironment.isDesktop = false;
      guidInputMock.input = 'hello';
      sendMock.sendMessageHandler.mockClear();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      guidInputMock.input = '';
      sendMock.isButtonDisabled = false;
    });

    it('sends once on desktop Enter and leaves Shift+Enter available for a newline', () => {
      render(<GuidPage />);
      const input = screen.getByTestId('guid-input');
      expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(true);
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
      expect(sendMock.sendMessageHandler).toHaveBeenCalledTimes(1);
    });

    it('respects the send button gate on Enter', () => {
      sendMock.isButtonDisabled = true;
      render(<GuidPage />);
      fireEvent.keyDown(screen.getByTestId('guid-input'), { key: 'Enter' });
      expect(sendMock.sendMessageHandler).not.toHaveBeenCalled();
    });

    it('ignores IME confirmation even when compositionend arrives before keydown', () => {
      render(<GuidPage />);
      const input = screen.getByTestId('guid-input');
      fireEvent.compositionStart(input);
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.compositionEnd(input);
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      expect(sendMock.sendMessageHandler).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(sendMock.sendMessageHandler).toHaveBeenCalledTimes(1);
    });

    it('leaves touch Enter available for a newline without sending', () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: none) and (pointer: coarse)' }));
      render(<GuidPage />);
      expect(fireEvent.keyDown(screen.getByTestId('guid-input'), { key: 'Enter' })).toBe(true);
      expect(sendMock.sendMessageHandler).not.toHaveBeenCalled();
    });

    it('lets the slash menu accept Enter only after IME confirmation', () => {
      guidInputMock.input = '/op';
      render(<GuidPage />);
      const input = screen.getByTestId('guid-input');
      guidInputMock.setInput.mockClear();
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
      expect(guidInputMock.setInput).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(guidInputMock.setInput).toHaveBeenCalledWith('');
      expect(sendMock.sendMessageHandler).not.toHaveBeenCalled();
    });
  });
});

describe('GuidInputCard prefill focus', () => {
  beforeEach(() => {
    runtimeEnvironment.isDesktop = true;
  });

  it('hides the project picker in the teacher WebUI', async () => {
    runtimeEnvironment.isDesktop = false;
    const { default: GuidInputCard } = await vi.importActual<
      typeof import('@/renderer/pages/guid/components/GuidInputCard')
    >('@/renderer/pages/guid/components/GuidInputCard');
    render(<GuidInputCard {...guidInputCardProps} />);
    expect(screen.queryByTestId('workspace-selector-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('guid-input')).toBeInTheDocument();
  });
  it('focuses a draft-preserving prefill on desktop', async () => {
    const { default: GuidInputCard } = await vi.importActual<
      typeof import('@/renderer/pages/guid/components/GuidInputCard')
    >('@/renderer/pages/guid/components/GuidInputCard');

    const originalDraft = 'Existing Guid draft';
    const { rerender } = render(
      <LayoutContext.Provider value={{ isMobile: false, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} input={originalDraft} focusRequestKey='desktop-prefill' />
      </LayoutContext.Provider>
    );

    const textarea = screen.getByTestId('guid-input');
    await waitFor(() => expect(textarea).toHaveFocus());
    expect((textarea as HTMLTextAreaElement).selectionStart).toBe(originalDraft.length);

    const outsideTarget = document.createElement('button');
    document.body.append(outsideTarget);
    outsideTarget.focus();
    rerender(
      <LayoutContext.Provider value={{ isMobile: false, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} focusRequestKey='desktop-prefill' />
      </LayoutContext.Provider>
    );
    await waitFor(() => expect(textarea).toHaveFocus());
    expect((textarea as HTMLTextAreaElement).selectionStart).toBe(guidInputCardProps.input.length);

    outsideTarget.focus();
    rerender(
      <LayoutContext.Provider value={{ isMobile: false, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} focusRequestKey='desktop-prefill' />
      </LayoutContext.Provider>
    );
    expect(outsideTarget).toHaveFocus();

    rerender(
      <LayoutContext.Provider value={{ isMobile: false, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} input={`${guidInputCardProps.input}!`} />
      </LayoutContext.Provider>
    );
    expect(outsideTarget).toHaveFocus();
    outsideTarget.remove();
  });

  it('does not force focus for a mobile prefill', async () => {
    const { default: GuidInputCard } = await vi.importActual<
      typeof import('@/renderer/pages/guid/components/GuidInputCard')
    >('@/renderer/pages/guid/components/GuidInputCard');

    render(
      <LayoutContext.Provider value={{ isMobile: true, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} focusRequestKey='mobile-prefill' />
      </LayoutContext.Provider>
    );

    expect(screen.getByTestId('guid-input')).not.toHaveFocus();
  });

  it('does not focus without an explicit request key', async () => {
    const { default: GuidInputCard } = await vi.importActual<
      typeof import('@/renderer/pages/guid/components/GuidInputCard')
    >('@/renderer/pages/guid/components/GuidInputCard');
    const outsideTarget = document.createElement('button');
    document.body.append(outsideTarget);
    outsideTarget.focus();

    render(
      <LayoutContext.Provider value={{ isMobile: false, siderCollapsed: false, setSiderCollapsed: vi.fn() }}>
        <GuidInputCard {...guidInputCardProps} />
      </LayoutContext.Provider>
    );

    expect(outsideTarget).toHaveFocus();
    outsideTarget.remove();
  });
});
