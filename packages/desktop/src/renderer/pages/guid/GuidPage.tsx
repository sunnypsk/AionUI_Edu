/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { buildGuidSlashCommands } from '@/common/chat/slash/guidSlashCommands';
import type { SlashCommandItem } from '@/common/chat/slash/types';
import type { IMcpServer } from '@/common/config/storage';
import { resolveLocaleKey } from '@/common/utils';
import type { AssistantDetail } from '@/common/types/agent/assistantTypes';

import { useInputFocusRing } from '@/renderer/hooks/chat/useInputFocusRing';
import { appendPromptToDraft } from '@/renderer/hooks/chat/useSendBoxDraft';
import { getFuzzyMatchIndices, useSlashCommandController } from '@/renderer/hooks/chat/useSlashCommandController';
import { isElectronDesktop } from '@/renderer/utils/platform';
import SlashCommandMenu, { type SlashCommandMenuItem } from '@/renderer/components/chat/SlashCommandMenu';
import { useHomeBackground } from '@/renderer/utils/theme/homeBackground';
import AsciiBackground from './components/AsciiBackground';
import GuidActionRow from './components/GuidActionRow';
import GuidInputCard from './components/GuidInputCard';
import { useGuidAssistantSelection } from './hooks/useGuidAssistantSelection';
import { useGuidInput } from './hooks/useGuidInput';
import { resolveGuidModel, useGuidSend } from './hooks/useGuidSend';
import RecentChats from './RecentChats';
import { ensureBackendMcpCatalog } from '@/renderer/hooks/mcp/catalog';
import { resolveGuidAssistantDefaults } from './utils/assistantDefaults';
import SpeechInputButton from '@/renderer/components/chat/SpeechInputButton';
import { chatFileRefPath, uploadFileRef } from '@/common/types/chatFile';
import { useOpenFileSelector } from '@/renderer/hooks/file/useOpenFileSelector';
import { appendSpeechTranscript } from '@/renderer/hooks/system/useSpeechInput';
import { useLiveTranscriptInsertion } from '@/renderer/hooks/system/useLiveTranscriptInsertion';
import { Button, ConfigProvider, Tag } from '@arco-design/web-react';
import { Headset, BookOpen, FolderUpload, SettingTwo } from '@icon-park/react';
import { studioApi } from '@/renderer/pages/studio/data/studioApi';
import type { StudioChatState } from '@/renderer/pages/studio/route';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import useSWR from 'swr';
import styles from './index.module.css';

type GuidNavigationState = {
  resetAssistant?: boolean;
  selectedAssistantId?: string;
  prefillPrompt?: string;
  prefillFiles?: string[];
  preservePrefillDraft?: boolean;
  focusPrefill?: boolean;
  workspace?: string;
  [key: string]: unknown;
};

const GuidPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const guidContainerRef = useRef<HTMLDivElement>(null);
  const guidLayoutRef = useRef<HTMLDivElement>(null);
  const { activeBorderColor, inactiveBorderColor, activeShadow } = useInputFocusRing();

  const localeKey = resolveLocaleKey(i18n.language);
  const isDesktop = isElectronDesktop();

  // --- Skills state ---
  // Skill metadata comes from the database-backed catalog. Built-in auto-inject
  // skills default checked; the rest are opt-in per conversation or pre-checked
  // by assistant defaults.
  const [allSkills, setAllSkills] = useState<Array<{ name: string; description: string; isAuto: boolean }>>([]);
  const [guidDisabledBuiltinSkills, setGuidDisabledBuiltinSkills] = useState<string[] | undefined>(undefined);
  const [guidEnabledSkills, setGuidEnabledSkills] = useState<string[] | undefined>(undefined);
  const [availableMcpServers, setAvailableMcpServers] = useState<IMcpServer[]>([]);
  const [guidSelectedMcpServerIds, setGuidSelectedMcpServerIds] = useState<string[] | undefined>(undefined);

  useEffect(() => {
    ipcBridge.fs.listAvailableSkills
      .invoke()
      .then((availableSkills) => {
        setAllSkills(
          availableSkills.map((s) => ({
            name: s.name,
            description: s.description,
            isAuto: s.source === 'builtin' && s.is_auto_inject,
          }))
        );
      })
      .catch(() => setAllSkills([]));
  }, []);

  useEffect(() => {
    void ensureBackendMcpCatalog()
      .then(({ allServers }) => {
        setAvailableMcpServers(allServers);
      })
      .catch((error) => {
        console.error('[GuidPage] Failed to load MCP catalog:', error);
        setAvailableMcpServers([]);
      });
  }, []);

  const handleToggleSkill = useCallback((skillName: string, isAuto: boolean) => {
    if (isAuto) {
      setGuidDisabledBuiltinSkills((prev) => {
        const list = prev ?? [];
        return list.includes(skillName) ? list.filter((s) => s !== skillName) : [...list, skillName];
      });
    } else {
      setGuidEnabledSkills((prev) => {
        const list = prev ?? [];
        return list.includes(skillName) ? list.filter((s) => s !== skillName) : [...list, skillName];
      });
    }
  }, []);

  const handleToggleMcpServer = useCallback((serverId: string) => {
    setGuidSelectedMcpServerIds((prev) => {
      const current = prev ?? [];
      return current.includes(serverId) ? current.filter((id) => id !== serverId) : [...current, serverId];
    });
  }, []);

  // --- Hooks ---
  const navState = location.state as GuidNavigationState | null;
  const resetAssistantRequested = navState?.resetAssistant === true;
  const preselectAssistantId = navState?.selectedAssistantId;
  const agentSelection = useGuidAssistantSelection({
    resetAssistant: resetAssistantRequested,
    preselectAssistantId,
    locationKey: location.key,
  });

  const guidInput = useGuidInput({
    locationState: location.state as { workspace?: string } | null,
  });
  // "Open in chat" from the audio studio attaches that project. Navigation state is cleared by a replace() right
  // after mount, so keep the project until the next non-replace navigation.
  const [studioProject, setStudioProject] = useState<StudioChatState['studioProject']>();
  useLayoutEffect(() => {
    const attached = (location.state as Partial<StudioChatState> | null)?.studioProject;
    if (attached) setStudioProject(attached);
    else if (navigationType !== 'REPLACE') setStudioProject(undefined);
  }, [location.key, location.state, navigationType]);
  const { data: studioProjects, error: studioError } = useSWR(studioProject ? 'studio.projects' : null, studioApi.list);
  // The folder comes from the host's list for the signed-in user, never from navigation state.
  const studioWorkspace = studioProject
    ? studioProjects?.find((project) => project.id === studioProject.id)?.workspace
    : undefined;
  const studioMissing = !!studioProject && (!!studioError || (!!studioProjects && !studioWorkspace));
  // The `/open` builtin + attach picker browse the backend machine's filesystem
  // (native dialog / server-fs) → `local` refs, not uploads.
  const { onSlashBuiltinCommand } = useOpenFileSelector({
    onFilesSelected: guidInput.handleFilesPicked,
  });
  // Display/remove lanes stay path-based; the ref kind is carried only by the
  // send path (useGuidSend).
  const displayFilePaths = useMemo(() => guidInput.files.map(chatFileRefPath), [guidInput.files]);

  const resetMentionOpen = useCallback<React.Dispatch<React.SetStateAction<boolean>>>(() => {}, []);
  const resetMentionQuery = useCallback<React.Dispatch<React.SetStateAction<string | null>>>(() => {}, []);
  const resetMentionActiveIndex = useCallback<React.Dispatch<React.SetStateAction<number>>>(() => {}, []);

  const selectedAssistantId = agentSelection.selectedAssistantId;
  const hasSelectedAssistant = selectedAssistantId !== null;
  const { data: selectedAssistantDetail } = useSWR(
    selectedAssistantId ? `guid.assistant.detail.${selectedAssistantId}.${localeKey}` : null,
    async (): Promise<AssistantDetail | null> =>
      ipcBridge.assistants.get
        .invoke({ id: selectedAssistantId!, locale: localeKey })
        .catch((_error: unknown): AssistantDetail | null => null)
  );
  const resolvedAssistantDefaults = useMemo(
    () => resolveGuidAssistantDefaults(selectedAssistantDetail),
    [selectedAssistantDetail]
  );
  const selectedSkillNames = useMemo(() => {
    const disabledBuiltinSkillSet = new Set(
      guidDisabledBuiltinSkills ?? resolvedAssistantDefaults.disabledBuiltinSkillIds
    );
    const enabledSkillSet = new Set(guidEnabledSkills ?? resolvedAssistantDefaults.skillIds);

    return allSkills
      .filter((skill) => (skill.isAuto ? !disabledBuiltinSkillSet.has(skill.name) : enabledSkillSet.has(skill.name)))
      .map((skill) => skill.name);
  }, [
    allSkills,
    guidDisabledBuiltinSkills,
    guidEnabledSkills,
    resolvedAssistantDefaults.disabledBuiltinSkillIds,
    resolvedAssistantDefaults.skillIds,
  ]);
  const skillDescriptionByName = useMemo(
    () => new Map(allSkills.map((skill) => [skill.name, skill.description])),
    [allSkills]
  );
  const guidBuiltinSlashCommands = useMemo<SlashCommandItem[]>(
    () => [
      {
        name: 'open',
        description: t('conversation.workspace.addFile', { defaultValue: 'Add File' }),
        kind: 'builtin',
        source: 'builtin',
      },
    ],
    [t]
  );
  const guidSlashCommands = useMemo(
    () =>
      buildGuidSlashCommands({
        builtinCommands: guidBuiltinSlashCommands,
        agentCommands: agentSelection.currentAgentAvailableCommands,
        selectedSkills: selectedSkillNames,
        descriptionByName: skillDescriptionByName,
        skillFallbackDescription: t('conversation.skills.slashHint', { defaultValue: 'Skill' }),
      }),
    [
      agentSelection.currentAgentAvailableCommands,
      guidBuiltinSlashCommands,
      selectedSkillNames,
      skillDescriptionByName,
      t,
    ]
  );
  const slashController = useSlashCommandController({
    input: guidInput.input,
    commands: guidSlashCommands,
    onExecuteBuiltin: (name) => {
      onSlashBuiltinCommand(name);
      guidInput.setInput('');
    },
    onSelectTemplate: (name) => {
      guidInput.setInput(`/${name} `);
    },
  });
  const slashMenuItems = useMemo<SlashCommandMenuItem[]>(
    () =>
      slashController.filteredCommands.map((command) => ({
        key: command.name,
        label: `/${command.name}`,
        description: command.description,
        badge: command.hint,
        highlightIndices: slashController.query
          ? getFuzzyMatchIndices(command.name, slashController.query)?.map((index) => index + 1)
          : undefined,
      })),
    [slashController.filteredCommands, slashController.query]
  );

  const send = useGuidSend({
    // Input state
    input: guidInput.input,
    setInput: guidInput.setInput,
    files: guidInput.files,
    setFiles: guidInput.setFiles,
    dir: guidInput.dir,
    setDir: guidInput.setDir,
    studioWorkspace,
    studioPending: !!studioProject && !studioWorkspace,
    setLoading: guidInput.setLoading,
    loading: guidInput.loading,

    // Agent state
    selectedAssistantId: agentSelection.selectedAssistantId,
    selectedAssistantBackend: agentSelection.selectedAssistantBackend,
    selectedMode: agentSelection.selectedMode,

    guidDisabledBuiltinSkills,
    guidEnabledSkills,
    assistantDefaultSkillIds: resolvedAssistantDefaults.skillIds,
    assistantDefaultDisabledBuiltinSkillIds: resolvedAssistantDefaults.disabledBuiltinSkillIds,
    availableMcpServers,
    selectedMcpServerIds: guidSelectedMcpServerIds,
    assistantDefaultMcpIds: resolvedAssistantDefaults.mcpIds,

    // Mention state reset
    setMentionOpen: resetMentionOpen,
    setMentionQuery: resetMentionQuery,
    setMentionSelectorOpen: resetMentionOpen,
    setMentionActiveIndex: resetMentionActiveIndex,

    // Navigation
    navigate,
    t,
    localeKey,
  });

  // --- Coordinated handlers (depend on multiple hooks) ---
  const [lessonFocus, setLessonFocus] = useState(0);
  const handleInputChange = useCallback(
    (value: string) => {
      setLessonFocus(0);
      guidInput.setInput(value);
    },
    [guidInput.setInput]
  );

  const handleEnterPress = useCallback(() => {
    if (!send.isButtonDisabled) send.sendMessageHandler();
  }, [send.isButtonDisabled, send.sendMessageHandler]);

  const devicePicker = useRef<HTMLInputElement>(null);
  const homeBackground = useHomeBackground();
  const model = resolveGuidModel(guidInput.files, studioWorkspace).model;
  // Sync disabledBuiltinSkills + enabledSkills from assistant detail defaults.
  useEffect(() => {
    if (!selectedAssistantId || !selectedAssistantDetail) {
      setGuidDisabledBuiltinSkills(undefined);
      setGuidEnabledSkills(undefined);
      return;
    }

    const resolvedDefaults = resolveGuidAssistantDefaults(selectedAssistantDetail);
    setGuidDisabledBuiltinSkills(resolvedDefaults.disabledBuiltinSkillIds);
    setGuidEnabledSkills(resolvedDefaults.skillIds);
  }, [selectedAssistantDetail, selectedAssistantId]);

  useEffect(() => {
    if (!selectedAssistantDetail) return;
    const defaults = resolveGuidAssistantDefaults(selectedAssistantDetail);
    if (
      defaults.permissionMode &&
      agentSelection.currentAgentModeOptions.some((mode) => mode.value === defaults.permissionMode)
    ) {
      agentSelection.setSelectedMode(defaults.permissionMode, { persistPreference: false });
    }
    setGuidSelectedMcpServerIds(defaults.mcpIds);
  }, [selectedAssistantDetail, agentSelection.currentAgentModeOptions, agentSelection.setSelectedMode]);

  const setGuidSelectedMode = useCallback(
    (mode: React.SetStateAction<string>) => {
      agentSelection.setSelectedMode(mode, { persistPreference: !hasSelectedAssistant });
    },
    [agentSelection, hasSelectedAssistant]
  );
  // Reset guid-local UI state before paint so same-route navigations do not
  // briefly show the previous draft or preset assistant layout. When a caller
  // navigates here with a `prefillPrompt` (e.g. "Create via chat" from the
  // scheduled tasks page), seed the input with it instead of clearing.
  //
  // The prefill is consumed once per navigation: a ref keyed on location.key
  // guards against re-seeding if the user later clears the input and returns to
  // this history entry (e.g. via back navigation), which would otherwise revive
  // the prompt from the still-present location.state.
  const consumedPrefillKeyRef = useRef<string | null>(null);
  // When a "via chat" navigation also pins an assistant (selectedAssistantId),
  // the assistant-selection cleanup effect below fires a state-clearing
  // replace() that churns location.key. That second pass has no prefillPrompt
  // and would otherwise wipe the freshly seeded input. This flag lets exactly
  // one such follow-up pass skip the clear, preserving the seeded prompt.
  const skipNextClearRef = useRef(false);
  useLayoutEffect(() => {
    const prefillState = location.state as GuidNavigationState | null;
    const prefillPrompt = prefillState?.prefillPrompt;
    const prefillFiles = prefillState?.prefillFiles;
    const preserveCurrentDraft = Boolean(prefillState?.preservePrefillDraft || skipNextClearRef.current);
    if (prefillPrompt && consumedPrefillKeyRef.current !== location.key) {
      // Consume prompt + optional attachments once.
      consumedPrefillKeyRef.current = location.key;
      skipNextClearRef.current = true;
      if (prefillState.preservePrefillDraft) {
        guidInput.setInput((draft) => appendPromptToDraft(draft, prefillPrompt));
      } else {
        guidInput.setInput(prefillPrompt);
        // Prefill attachments (e.g. "via chat" screenshots) arrive as bare paths
        // with no source tag; treat them as uploads to preserve prior behavior.
        guidInput.setFiles(prefillFiles && prefillFiles.length > 0 ? prefillFiles.map(uploadFileRef) : []);
      }
    } else if (skipNextClearRef.current) {
      // This pass is the state-clearing replace() right after a prefill — keep
      // the seeded input instead of clearing it.
      skipNextClearRef.current = false;
    } else {
      guidInput.setInput('');
      guidInput.setFiles([]);
    }
    guidInput.setLoading(false);
    if (!preserveCurrentDraft && !(location.state as { workspace?: string } | null)?.workspace) {
      guidInput.setDir('');
    }
  }, [guidInput.setDir, guidInput.setFiles, guidInput.setInput, guidInput.setLoading, location.key, location.state]);

  // A draft-preserving prefill is an action, not durable navigation state.
  // Strip it after consumption so browser history or a remount cannot replay it.
  useEffect(() => {
    const prefillState = location.state as GuidNavigationState | null;
    if (!prefillState?.preservePrefillDraft || !prefillState.prefillPrompt) return;

    const {
      prefillPrompt: _prefillPrompt,
      prefillFiles: _prefillFiles,
      preservePrefillDraft: _preservePrefillDraft,
      focusPrefill: _focusPrefill,
      ...remainingState
    } = prefillState;
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: Object.keys(remainingState).length > 0 ? remainingState : null,
    });
  }, [location.hash, location.pathname, location.search, location.state, navigate]);

  // Clear resetAssistant from location.state after the hook has consumed it,
  // so that re-renders don't re-trigger the reset logic.
  //
  // Must go through React Router's navigate — raw window.history.replaceState
  // with `location.pathname` would write the HashRouter virtual path (e.g.
  // '/guid') into the browser's real URL and strip the leading '#'. On the
  // next hard reload, the browser would then request '/guid' directly from
  // the dev server (which has no SPA fallback) and 404.
  useEffect(() => {
    if (!resetAssistantRequested && !preselectAssistantId) return;
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [resetAssistantRequested, preselectAssistantId, location.pathname, location.search, location.hash, navigate]);

  // Each visit gets a fresh background. Replace navigations only strip consumed
  // state from the current visit, so they keep the background already showing.
  const [backgroundVisitKey, setBackgroundVisitKey] = useState(location.key);
  const backgroundKeyRef = useRef(location.key);
  useLayoutEffect(() => {
    const key = location.key;
    const isNewVisit = navigationType !== 'REPLACE' && backgroundKeyRef.current !== key;
    backgroundKeyRef.current = key;
    // Skip setState when nothing changed so same-route rerenders don't schedule updates.
    if (isNewVisit) setBackgroundVisitKey(key);
  }, [location.key, navigationType]);

  const handleSpeechTranscript = useCallback(
    (transcript: string) => {
      guidInput.setInput((prev) => appendSpeechTranscript(prev, transcript));
    },
    [guidInput.setInput]
  );
  const { handleLiveTranscript } = useLiveTranscriptInsertion(guidInput.setInput);

  // Build the action row
  const actionRowNode = (
    <GuidActionRow
      devicePicker={devicePicker}
      files={displayFilePaths}
      onFilesUploaded={guidInput.handleFilesUploaded}
      onFilesPicked={guidInput.handleFilesPicked}
      modeBackend={agentSelection.selectedAssistantBackend}
      selectedMode={agentSelection.selectedMode}
      dynamicModes={agentSelection.currentAgentModeOptions}
      onModeSelect={setGuidSelectedMode}
      allSkills={allSkills}
      disabledBuiltinSkills={guidDisabledBuiltinSkills ?? []}
      enabledSkills={guidEnabledSkills ?? []}
      onToggleSkill={handleToggleSkill}
      mcpServers={availableMcpServers}
      selectedMcpServerIds={guidSelectedMcpServerIds ?? []}
      onToggleMcpServer={handleToggleMcpServer}
      speechInputNode={
        <SpeechInputButton onLiveTranscript={handleLiveTranscript} onTranscript={handleSpeechTranscript} />
      }
      loading={guidInput.loading}
      isButtonDisabled={send.isButtonDisabled}
      onSend={send.sendMessageHandler}
    />
  );
  const slashCommandMenuNode = slashController.isOpen ? (
    <SlashCommandMenu
      title={t('messages.slash.title', { defaultValue: 'Commands' })}
      hint={t('messages.slash.hint', { defaultValue: 'Type / to open command menu' })}
      items={slashMenuItems}
      activeIndex={slashController.activeIndex}
      loading={false}
      onHoverItem={slashController.setActiveIndex}
      onSelectItem={(item) => {
        const targetIndex = slashController.filteredCommands.findIndex((command) => command.name === item.key);
        if (targetIndex >= 0) {
          slashController.onSelectByIndex(targetIndex);
        }
      }}
      emptyText={t('messages.slash.empty', { defaultValue: 'No commands found' })}
    />
  ) : null;

  return (
    <ConfigProvider getPopupContainer={() => guidContainerRef.current || document.body}>
      <div ref={guidContainerRef} className={styles.guidContainer}>
        {homeBackground && <AsciiBackground visitKey={backgroundVisitKey} clearRef={guidLayoutRef} />}
        <div ref={guidLayoutRef} className={`${styles.guidLayout} ${isDesktop ? '' : styles.webLayout}`}>
          <div className={styles.heroHeader}>
            <h1>{t('conversation.welcome.title')}</h1>
          </div>

          {studioProject && (
            <div className={styles.studioAttachment}>
              <Tag
                closable
                color={studioMissing ? 'red' : 'arcoblue'}
                icon={<Headset fill='currentColor' />}
                onClose={() => setStudioProject(undefined)}
              >
                {t(studioMissing ? 'messages.studio.chat.missing' : 'messages.studio.chat.attached', {
                  title: studioProject.title,
                })}
              </Tag>
            </div>
          )}
          <GuidInputCard
            focusRequestKey={
              lessonFocus
                ? String(lessonFocus)
                : navState?.focusPrefill && navState.prefillPrompt
                  ? location.key
                  : undefined
            }
            input={guidInput.input}
            onInputChange={handleInputChange}
            onEnterPress={handleEnterPress}
            onKeyDownIntercept={slashController.onKeyDown}
            onPaste={guidInput.onPaste}
            onFocus={guidInput.handleTextareaFocus}
            onBlur={guidInput.handleTextareaBlur}
            placeholder={t('conversation.welcome.placeholder')}
            isInputActive={guidInput.isInputFocused}
            isFileDragging={guidInput.isFileDragging}
            activeBorderColor={activeBorderColor}
            inactiveBorderColor={inactiveBorderColor}
            activeShadow={activeShadow}
            dragHandlers={guidInput.dragHandlers}
            files={displayFilePaths}
            onRemoveFile={guidInput.handleRemoveFile}
            actionRow={actionRowNode}
            slashCommandMenu={slashCommandMenuNode}
            workspaceDir={guidInput.dir}
            onSelectWorkspace={(dir) => guidInput.setDir(dir)}
            onClearWorkspace={() => guidInput.setDir('')}
          />
          <div className={styles.homeBar}>
            <div className={styles.launchers} data-testid='guid-quick-actions'>
              <Button icon={<FolderUpload fill='currentColor' />} onClick={() => devicePicker.current?.click()}>
                {t('common.upload')}
              </Button>
              <Button
                icon={<BookOpen fill='currentColor' />}
                onClick={() => {
                  guidInput.setInput((draft) => appendPromptToDraft(draft, t('conversation.welcome.lessonPrompt')));
                  setLessonFocus((count) => count + 1);
                }}
              >
                {t('conversation.welcome.lesson')}
              </Button>
              <Button icon={<Headset fill='currentColor' />} onClick={() => void navigate('/audio')}>
                {t('messages.studio.nav')}
              </Button>
            </div>
            <Button
              type='text'
              className={styles.model}
              title={t('codex.settings.title')}
              icon={<SettingTwo fill='currentColor' />}
              onClick={() => void navigate('/settings/agent')}
            >
              {model}
            </Button>
          </div>
          {!studioProject && <RecentChats />}
        </div>
      </div>
    </ConfigProvider>
  );
};

export default GuidPage;
