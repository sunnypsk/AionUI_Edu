import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Message, Modal, Radio, Space, Spin } from '@arco-design/web-react';
import { Redo, Undo, CheckOne } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import type { ListeningProject, ListeningSegment, ListeningState } from '@/common/types/platform/listeningProject';
import { listeningApi, type ListeningError } from '@/renderer/pages/listening/data/api';
import type { EditorSource } from '@/renderer/pages/listening/data/source';
import { draft as edits, newSegment, type NewSegmentType } from '@/renderer/pages/listening/editing/draft';
import {
  deleteClipRange,
  insertSegment,
  removeSegments,
  splitClip,
} from '@/renderer/pages/listening/editing/operations';
import { useEditorShortcuts } from '@/renderer/pages/listening/editing/useEditorShortcuts';
import { applyTranscripts, needsTranscript } from '@/renderer/pages/listening/editing/transcripts';
import { SearchBar } from '@/renderer/pages/listening/layout/SearchBar';
import { PlaybackControls } from '@/renderer/pages/listening/playback/PlaybackControls';
import { usePlayer } from '@/renderer/pages/listening/playback/usePlayer';
import { Timeline } from '@/renderer/pages/listening/timeline/Timeline';
import { useZoom } from '@/renderer/pages/listening/timeline/useZoom';
import { useSelection, type ViewMode } from '@/renderer/pages/listening/editing/useSelection';
import { ClipPicker } from '@/renderer/pages/listening/layout/ClipPicker';
import { Overview } from '../playback/Overview';
import { QaPanel } from '../panels/QaPanel';
import { EditorPanes } from './EditorPanes';
import { speakerMap } from '../script/speakers';
import type { ReplacementContext } from '../script/replacement/ReplacementPanel';
import { Inspector } from '@/renderer/pages/listening/layout/Inspector';
import { ProjectSettings } from '@/renderer/pages/listening/layout/ProjectSettings';
import { TransportBar } from '@/renderer/pages/listening/layout/TransportBar';
import { ScriptView } from '@/renderer/pages/listening/script/ScriptView';
import { CapabilityBanner } from '@/renderer/pages/listening/panels/CapabilityBanner';
import { TaskIssues } from '@/renderer/pages/listening/panels/RenderPanel';
import { ExportMenu } from '@/renderer/pages/listening/panels/ExportMenu';
import {
  currentTrack,
  errorKey,
  latestTask,
  isActive,
  previewState,
  generationStatus,
  ungeneratedIds,
  readCapabilities,
  summarize,
} from '@/renderer/pages/listening/data/status';
import { useProjectDraft } from '@/renderer/pages/listening/editing/useProjectDraft';
import { TopBar } from '@/renderer/pages/listening/layout/TopBar';
import { blankLine, hasBlankFields, invalidClip } from '@/renderer/pages/listening/editing/validation';
import styles from '@/renderer/pages/listening/ListeningPage.module.css';

/** Host-side segment cache directory, mirrored from the web host's SEGMENT_CACHE. */
const CACHE_DIRECTORY = 'listening/.segments';

/** The app uses a hash router; setting the hash also works where the editor renders outside it. */
const openToolSettings = (): void => {
  window.location.hash = '#/settings/tools';
};

/** What a side panel (the studio media browser) may do to the open project. */
export type EditorPanelContext = {
  project: ListeningProject;
  /** Host tasks of this project, newest first; polled quickly while any is running. */
  tasks: ListeningState['tasks'];
  disabled: boolean;
  /** Insert segments after the selection (or at the playhead in the timeline), keeping their order. */
  insert: (segments: ListeningSegment[]) => void;
};

/** Clips per transcript request, matching the host limit. */
const MAX_TRANSCRIBE = 200;

/** Studio projects only add speech and pauses directly; recordings come from the media panel. */
const STUDIO_INSERTS: NewSegmentType[] = ['speech', 'pause'];

/** Full-screen editor body for a listening project: script, preview, render progress and QA review. */
export function ListeningEditor({
  source,
  onBack,
  sidePanel,
  startWithMedia,
  headerActions,
}: {
  /** Undefined while the owning conversation or studio project is still loading. */
  source: EditorSource | undefined;
  onBack?: () => void;
  startWithMedia?: boolean;
  sidePanel?: (context: EditorPanelContext) => React.ReactNode;
  /** Extra header buttons; `flush` saves pending edits first and resolves true when nothing is left unsaved. */
  headerActions?: (context: { title?: string; flush: () => Promise<boolean> }) => React.ReactNode;
}): React.ReactElement {
  const { t } = useTranslation();
  // Hook-based Message/Modal render inside this tree, which React 19 requires (no ReactDOM.render).
  const [message, messageHolder] = Message.useMessage();
  const [modal, modalHolder] = Modal.useModal();
  const target = source?.target;
  const conversation = source?.conversation;
  const report = useCallback(
    (error: ListeningError) =>
      message.error?.({
        content: (
          <>
            {t(errorKey(error.code))}
            {error.details.length > 0 && <div className={styles.details}>{error.details.join('\n')}</div>}
          </>
        ),
      }),
    [t, message]
  );
  const model = useProjectDraft(target, report);
  const unsaved = model.saveState !== 'saved';
  useEffect(() => {
    if (!unsaved) return;
    // The browser shows its own leave-page prompt; the message text is ignored by modern browsers.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  const [lexiconOpen, setLexiconOpen] = useState<string[]>([]);
  const fileUrl = useCallback((relative: string) => source?.fileUrl(relative), [source]);
  const { data: reported } = useSWR(
    source ? ['edu.audio.capabilities', conversation?.id ?? ''] : null,
    ([, conversationId]) => listeningApi.capabilities(conversationId || undefined),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const capabilities = readCapabilities(reported);
  const [reviewing, setReviewing] = useState(false);
  const [reviewFocus, setReviewFocus] = useState<{ index: number }>();
  const [request, setRequest] = useState<ReplacementContext['request']>();
  const [hideMedia, setHideMedia] = useState(false);
  const [hideInspector, setHideInspector] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [panel, setPanel] = useState<'media' | 'inspector'>();
  useEffect(() => {
    const compact = window.matchMedia?.('(max-width: 1140px)');
    if (!compact) return;
    setCompactMode(compact.matches);
    if (compact.matches && startWithMedia) setPanel('media');
    const restore = () => {
      setCompactMode(compact.matches);
      if (!compact.matches) setPanel(undefined);
    };
    compact.addEventListener?.('change', restore);
    return () => compact.removeEventListener?.('change', restore);
  }, [startWithMedia]);
  const [focus, setFocus] = useState<{ id: string; nonce: number }>();
  const jump = useCallback((id: string) => {
    setPanel(undefined);
    setFocus((previous) => ({ id, nonce: (previous?.nonce ?? 0) + 1 }));
  }, []);
  const { state: savedState, draft: project, busy } = model;
  const state = useMemo(
    () => (project && savedState ? previewState(project, savedState) : savedState),
    [project, savedState]
  );
  const rendering = !!state?.tasks.some(
    (task) => task.kind === 'track' && (task.status === 'queued' || task.status === 'running')
  );
  // Autosaves run in the background; only explicit actions (renders, previews) lock the editor.
  const disabled = busy && model.saveState !== 'saving';
  const { selection, select, selectSegment } = useSelection(project);
  const [view, setView] = useState<ViewMode>('script');
  const [phrase, setPhrase] = useState('');
  const [picking, setPicking] = useState(false);
  const zoom = useZoom();
  const player = usePlayer(project, state, target, source ? fileUrl : undefined);
  const speakers = useMemo(() => (project ? speakerMap(project) : undefined), [project]);
  const playhead = player.time;
  const activeId = player.entries.find((entry) => playhead >= entry.start && playhead < entry.end)?.segmentId;
  const showRight = compactMode ? panel === 'inspector' : !hideInspector;
  const showReview = (index?: number) => {
    setReviewFocus(index === undefined ? undefined : { index });
    setReviewing(true);
    setHideInspector(false);
    if (compactMode) setPanel('inspector');
  };
  const goToLine = (id: string) => {
    const section = project?.sections.find((item) => item.segments.some((segment) => segment.id === id));
    if (section) reveal(section.id, id, false);
    setView('script');
    jump(id);
  };
  const editor = useRef<HTMLDivElement>(null);
  const pauseAudio = (except?: EventTarget) => {
    editor.current?.querySelectorAll('audio').forEach((audio) => {
      if (audio !== except && !audio.paused) audio.pause();
    });
  };
  useEffect(() => {
    if (player.playing) pauseAudio();
  }, [player.playing]);
  const seek = player.seek;
  const issueIds = Object.entries(state?.segments ?? {})
    .filter(([, segment]) => segment.qa && segment.qa.similarity < (state?.qaThreshold ?? 1) && !segment.qa.accepted)
    .map(([id]) => id);
  const openIssues = issueIds.length;
  const current = state ? currentTrack(state, model.dirty) : undefined;
  useEffect(() => {
    setRequest(undefined);
    setReviewFocus(undefined);
  }, [current?.id]);
  const pending = openIssues + (current?.findings?.filter((f) => !f.decision).length ?? 0);
  const analysis = state ? latestTask(state.tasks, 'analysis') : undefined;
  const ttsUnavailable =
    capabilities && !capabilities.tts.available ? (capabilities.tts.reason ?? 'AUDIO_UNAVAILABLE') : undefined;
  const renderUnavailable = capabilities ? !capabilities.render.available : false;
  const generationTask = state?.tasks.find((task) => task.kind === 'segments' && isActive(task));
  const missingIds = project && state ? ungeneratedIds(project, state) : [];
  const generationStates = useMemo(
    () => (state ? generationStatus(state) : new Map<string, 'running' | 'failed'>()),
    [state]
  );
  const transcriptionUnavailable =
    capabilities && !capabilities.transcription.available
      ? (capabilities.transcription.reason ?? 'AUDIO_CODEX_LOGIN_REQUIRED')
      : undefined;
  const transcriptTask = state?.tasks.find((task) => task.kind === 'transcript' && isActive(task));
  const transcribing = useMemo(() => new Set(transcriptTask?.segmentIds ?? []), [transcriptTask]);
  /** Clips that need a transcript: never transcribed, empty, or stale after a split or trim. */
  const untranscribedIds = (project?.sections ?? [])
    .flatMap((section) => section.segments)
    .filter((segment) => segment.type === 'clip' && !!segment.path.trim() && needsTranscript(segment))
    .map((segment) => segment.id);
  const projectRef = useRef(project);
  projectRef.current = project;
  /** Transcript tasks seen running in this editor; their results are applied to the draft once they finish. */
  const watchedTranscripts = useRef(new Set<string>());
  useEffect(() => {
    for (const task of state?.tasks ?? []) {
      if (task.kind !== 'transcript') continue;
      if (isActive(task)) {
        watchedTranscripts.current.add(task.id);
        continue;
      }
      if (!watchedTranscripts.current.delete(task.id)) continue;
      if (task.status === 'failed') report({ code: task.error ?? 'AUDIO_FAILED', details: [] });
      const results = task.transcripts;
      // Results from earlier sessions are never re-applied, so later manual edits are not overwritten.
      if (results && projectRef.current && applyTranscripts(projectRef.current, results) !== projectRef.current)
        model.edit((current) => applyTranscripts(current, results));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only task changes matter; the draft is read via ref.
  }, [state?.tasks]);
  /** Select a segment and, for a plain click, move the playhead to its first play. */
  const reveal = (sectionId: string, segmentId: string, extend: boolean) => {
    selectSegment(sectionId, segmentId, extend);
    if (extend) return;
    const entry = player.entries.find((item) => item.segmentId === segmentId);
    if (entry) seek(entry.start);
  };
  const transcribe = (ids: string[]): void => {
    void guarded(() => model.transcribe(ids.slice(0, MAX_TRANSCRIBE)));
  };

  const guarded = async (action: () => Promise<unknown>): Promise<void> => {
    const invalid = project && invalidClip(project);
    if (invalid) {
      jump(invalid);
      message.warning?.(t('messages.listening.errors.invalid'));
      return;
    }
    if (project && hasBlankFields(project)) {
      const blank = blankLine(project);
      if (blank) jump(blank);
      message.warning?.(t('messages.listening.errors.blankFields'));
      return;
    }
    await action();
  };
  const download = async (relative: string, name: string) => {
    if (!source) throw new Error('project unavailable');
    await source.download(relative, name);
  };
  const save = () =>
    guarded(async () => {
      if (await model.save()) message.success?.(t('messages.listening.saved'));
    });
  const close = async (then?: () => void) => {
    const leave = () => {
      onBack?.();
      then?.();
    };
    // Save what the autosave has not reached yet; ask only when that fails.
    if (await model.flush()) return leave();
    modal.confirm?.({
      title: t('messages.listening.unsaved.title'),
      content: t('messages.listening.unsaved.content'),
      okText: t('messages.listening.unsaved.discard'),
      okButtonProps: { status: 'danger' },
      onOk: () => {
        void model.reload();
        leave();
      },
    });
  };
  /** Section and index at the segment boundary nearest the playhead (repeats count as the first play). */
  const playheadSlot = (): { sectionId: string; index: number } | undefined => {
    const entry =
      player.entries.find((item) => playhead >= item.start && playhead < item.end) ??
      (playhead >= player.duration ? player.entries.at(-1) : undefined);
    if (!entry || !project) return undefined;
    const section = project.sections.find((item) => item.id === entry.sectionId)!;
    if (!entry.segmentId) return { sectionId: section.id, index: section.segments.length };
    const position = section.segments.findIndex((s) => s.id === entry.segmentId);
    return { sectionId: section.id, index: position + (playhead > (entry.start + entry.end) / 2 ? 1 : 0) };
  };
  /** Insert after the selection; in the timeline with nothing selected, at the playhead. Order is kept. */
  const insertSegments = (segments: ListeningSegment[]) => {
    if (!project || !segments.length) return;
    let slot = selection.kind === 'none' && view === 'timeline' ? playheadSlot() : undefined;
    if (!slot) {
      const anchorId =
        selection.kind === 'segments'
          ? selection.ids[selection.ids.length - 1]
          : selection.kind === 'range'
            ? selection.clipId
            : undefined;
      const section =
        project.sections.find((item) => item.segments.some((s) => s.id === anchorId)) ??
        (selection.kind === 'section' ? project.sections.find((item) => item.id === selection.sectionId) : undefined) ??
        project.sections[0];
      const index = anchorId ? section.segments.findIndex((s) => s.id === anchorId) + 1 : section.segments.length;
      slot = { sectionId: section.id, index };
    }
    setPanel(undefined);
    const { sectionId, index } = slot;
    model.edit((current) =>
      segments.reduce((next, segment, offset) => insertSegment(next, sectionId, index + offset, segment), current)
    );
    select({ kind: 'segments', sectionId, ids: segments.map((segment) => segment.id) });
  };
  const insertAtSelection = (segment: ListeningSegment) => insertSegments([segment]);
  /** Split the clip under the playhead at the matching source time. */
  const split = () => {
    const entry = player.entries.find((item) => item.type === 'clip' && playhead >= item.start && playhead < item.end);
    if (!entry?.segmentId || !project) return;
    const clip = project.sections.flatMap((section) => section.segments).find((s) => s.id === entry.segmentId);
    if (clip?.type === 'clip')
      model.edit((current) => splitClip(current, clip.id, clip.start + playhead - entry.start));
  };
  const remove = () => {
    if (selection.kind === 'range')
      model.edit((current) => deleteClipRange(current, selection.clipId, selection.start, selection.end));
    else if (selection.kind === 'segments') model.edit((current) => removeSegments(current, selection.ids));
  };
  useEditorShortcuts({
    togglePlay: player.toggle,
    split,
    remove,
    undo: model.undo,
    redo: model.redo,
    nudge: player.nudge,
    saveNow: () => void model.flush(),
  });
  const insert = (type: NewSegmentType) => {
    if (!project) return;
    if (type === 'clip') setPicking(true);
    else insertAtSelection(newSegment(project, type));
  };
  const rowContext = {
    fileUrl,
    cacheDirectory: CACHE_DIRECTORY,
    onAddLexicon: () => addLexicon(),
    transcription: {
      running: transcribing,
      disabled: disabled || !!transcriptTask,
      unavailable: transcriptionUnavailable,
      onTranscribe: (id: string) => transcribe([id]),
    },
    generation: {
      status: generationStates,
      disabled: disabled || !!generationTask,
      unavailable: ttsUnavailable,
      onGenerate: (id: string): void => {
        void guarded(() => model.generate([id]));
      },
    },
    replacement: {
      tasks: state?.tasks ?? [],
      revision: state?.revision ?? '',
      dirty: model.dirty,
      disabled,
      unavailable: ttsUnavailable,
      defaultVoice: project?.defaults.voice ?? 'HiuMaan',
      fileUrl,
      phrase,
      request,
      onLocate: transcriptionUnavailable ? undefined : model.locate,
      onPreview: async (request: Parameters<typeof model.previewReplacement>[0]) => {
        let taskId: string | undefined;
        await guarded(async () => {
          taskId = await model.previewReplacement(request);
        });
        return taskId;
      },
      onApply: (previewId: string): Promise<boolean> => model.applyReplacement(previewId),
      onCancel: (taskId: string): void => void model.cancel(taskId),
    },
  };
  const addLexicon = () => {
    model.edit((current) => edits.setLexicon(current, [...current.lexicon, { match: '', speak: '' }]));
    setLexiconOpen(['lexicon']);
  };

  return (
    <>
      {messageHolder}
      {modalHolder}
      <div className={styles.page}>
        <TopBar
          title={project?.title}
          backLabel={source?.studio ? t('messages.studio.editor.backToLibrary') : undefined}
          disabled={disabled}
          onTitleChange={(title) => model.edit((current) => ({ ...current, title }))}
          onBack={onBack ? () => void close() : undefined}
        >
          {headerActions?.({ title: project?.title, flush: model.flush })}
          <span className={styles.saveState}>{t('messages.listening.player.loudnessNote')}</span>
          <span className={styles.saveState} role='status'>
            {t(`messages.listening.save.${model.saveState}`)}
          </span>
          <Button
            disabled={!model.canUndo || disabled}
            aria-label={t('messages.listening.actions.undo')}
            icon={<Undo />}
            onClick={model.undo}
          />
          <Button
            disabled={!model.canRedo || disabled}
            aria-label={t('messages.listening.actions.redo')}
            icon={<Redo />}
            onClick={model.redo}
          />
          <Button disabled={!model.dirty || disabled} loading={busy && model.dirty} onClick={() => void save()}>
            {t('messages.listening.actions.save')}
          </Button>
          <Button
            type='primary'
            loading={!!generationTask}
            disabled={!project || disabled || !missingIds.length || !!generationTask || !!ttsUnavailable}
            onClick={() => void guarded(() => model.generate(missingIds))}
          >
            {t('messages.listening.generate.all', { count: missingIds.length })}
          </Button>
          {untranscribedIds.length > 0 && !transcriptionUnavailable && (
            <Button
              loading={!!transcriptTask}
              disabled={disabled || !!transcriptTask}
              onClick={() => transcribe(untranscribedIds)}
            >
              {t('messages.listening.transcribe.all', { count: untranscribedIds.length })}
            </Button>
          )}
          {generationTask && (
            <Button size='small' status='danger' onClick={() => void model.cancel(generationTask.id)}>
              {t('messages.listening.generate.stop')}
            </Button>
          )}
          {state && project && (
            <ExportMenu
              summary={summarize(project, state)}
              state={state}
              dirty={model.dirty}
              current={current}
              hasOlderTrack={state.tasks.some(
                (task) => task.kind === 'track' && task.status === 'completed' && !task.previewSections?.length
              )}
              disabled={disabled}
              renderDisabled={disabled || rendering || renderUnavailable}
              onRender={() => void guarded(() => model.render())}
              openIssues={openIssues}
              firstIssue={issueIds[0]}
              fileUrl={fileUrl}
              onJump={goToLine}
              onBundle={async () => {
                let id: string | undefined;
                await guarded(async () => {
                  id = await model.bundle();
                });
                return id;
              }}
              onCancel={(id) => void model.cancel(id)}
              onDownload={download}
            />
          )}
        </TopBar>
        {model.loadError ? (
          <Alert
            type='error'
            content={t(
              model.loadError.code === 'AUDIO_FILE_NOT_FOUND'
                ? 'messages.listening.errors.projectMissing'
                : 'messages.listening.loadFailed'
            )}
            action={
              <Button size='mini' onClick={() => void model.reload()}>
                {t('messages.listening.actions.retry')}
              </Button>
            }
          />
        ) : !state ? (
          <Spin className={styles.loading} />
        ) : !project ? (
          <Alert
            type='warning'
            title={t('messages.listening.invalid')}
            content={<div className={styles.details}>{state.details?.join('\n')}</div>}
          />
        ) : (
          <div
            ref={editor}
            className={styles.editor}
            onPlayCapture={(event) => {
              pauseAudio(event.target);
              if (player.playing) player.toggle();
            }}
          >
            <CapabilityBanner capabilities={capabilities} onOpenSettings={() => void close(openToolSettings)} />
            {model.conflict && (
              <Alert
                type='warning'
                content={t('messages.listening.conflict.content')}
                action={
                  <Space direction='vertical' size={4}>
                    <Button size='mini' onClick={() => void model.reload()}>
                      {t('messages.listening.conflict.reload')}
                    </Button>
                    <Button size='mini' status='warning' onClick={() => void model.save({ overwrite: true })}>
                      {t('messages.listening.conflict.overwrite')}
                    </Button>
                  </Space>
                }
              />
            )}
            {analysis?.issues?.length ? (
              <Alert
                type='warning'
                title={t('messages.listening.analysis.blockedTitle')}
                content={
                  <>
                    {t('messages.listening.analysis.blocked')}
                    <TaskIssues issues={analysis.issues} onJump={jump} />
                  </>
                }
              />
            ) : null}
            <div className={styles.viewBar}>
              <Radio.Group
                type='button'
                size='small'
                value={panel ?? view}
                onChange={(value: ViewMode) => {
                  setPanel(undefined);
                  setView(value);
                }}
                options={[
                  { value: 'script', label: t('messages.listening.view.script') },
                  { value: 'timeline', label: t('messages.listening.view.timeline') },
                ]}
              />
              <div className={styles.panelTabs}>
                {sidePanel && (
                  <Button
                    size='small'
                    aria-pressed={compactMode ? panel === 'media' : !hideMedia}
                    onClick={() =>
                      compactMode ? setPanel(panel === 'media' ? undefined : 'media') : setHideMedia(!hideMedia)
                    }
                  >
                    {t('messages.studio.media.title')}
                  </Button>
                )}
                <Button
                  size='small'
                  aria-pressed={showRight && !reviewing}
                  onClick={() => {
                    setReviewing(false);
                    if (compactMode) setPanel(showRight && !reviewing ? undefined : 'inspector');
                    else setHideInspector(showRight && !reviewing);
                  }}
                >
                  {t('messages.listening.inspector.title')}
                </Button>
              </div>
              <Button
                size='small'
                className={styles.reviewButton}
                aria-pressed={showRight && reviewing}
                icon={<CheckOne fill='currentColor' />}
                onClick={() => {
                  if (showRight && reviewing) {
                    setReviewing(false);
                    if (compactMode) setPanel(undefined);
                  } else showReview();
                }}
              >
                {t('messages.listening.review.panel')}
                {pending > 0 && <span className={styles.pending}>{pending}</span>}
              </Button>
              <SearchBar
                onQuery={setPhrase}
                project={project}
                onFound={(sectionId, segmentId) => {
                  reveal(sectionId, segmentId, false);
                  jump(segmentId);
                }}
              />
            </div>
            <EditorPanes
              panel={panel}
              hideMedia={hideMedia}
              hideInspector={hideInspector}
              reviewing={reviewing}
              media={sidePanel?.({ project, tasks: state.tasks, disabled, insert: insertSegments })}
              inspector={
                reviewing ? (
                  <QaPanel
                    current={current}
                    state={state}
                    fileUrl={fileUrl}
                    disabled={disabled || model.dirty}
                    focus={reviewFocus}
                    onDecision={model.decide}
                    onAccept={(id, accepted) => void model.acceptQa(id, accepted)}
                    onJump={goToLine}
                    onReplace={(finding) => {
                      if (!finding.segmentId || !current) return;
                      const clipId = finding.segmentId;
                      const clip = project.sections.flatMap((s) => s.segments).find((segment) => segment.id === clipId);
                      if (clip?.type !== 'clip') return;
                      const range = finding.sourceRange;
                      const marks =
                        range && range.start >= clip.start && range.end <= clip.end && range.end > range.start
                          ? range
                          : undefined;
                      setRequest((previous) => ({
                        clipId,
                        nonce: (previous?.nonce ?? 0) + 1,
                        marks,
                        text: marks ? finding.expected : undefined,
                      }));
                      goToLine(clipId);
                    }}
                  />
                ) : (
                  <Inspector
                    view={view}
                    selection={selection}
                    project={project}
                    state={state}
                    disabled={disabled}
                    row={{
                      ...rowContext,
                      onChange: (segment) =>
                        model.edit((current) => {
                          const section = current.sections.find((item) =>
                            item.segments.some((s) => s.id === segment.id)
                          );
                          return section ? edits.updateSegment(current, section.id, segment) : current;
                        }),
                      onSegmentMove: (sectionId, segmentId, offset) =>
                        model.edit((current) => edits.moveSegment(current, sectionId, segmentId, offset)),
                      onSegmentRemove: (sectionId, segmentId) =>
                        model.edit((current) => edits.removeSegment(current, sectionId, segmentId)),
                      onAcceptQa: (segmentId, accepted) => void model.acceptQa(segmentId, accepted),
                    }}
                    onDeleteRange={remove}
                    onSectionChange={(sectionId, patch) =>
                      model.edit((current) => edits.updateSection(current, sectionId, patch))
                    }
                    projectSettings={
                      <ProjectSettings
                        project={project}
                        disabled={disabled}
                        lexiconOpen={lexiconOpen}
                        onLexiconOpen={setLexiconOpen}
                        onEdit={model.edit}
                      />
                    }
                  />
                )
              }
            >
              {view === 'script' ? (
                <ScriptView
                  project={project}
                  state={state}
                  disabled={disabled}
                  focus={focus}
                  speakers={speakers}
                  activeId={player.playing || playhead > 0 ? activeId : undefined}
                  selection={selection}
                  rowContext={rowContext}
                  onEdit={model.edit}
                  onJump={jump}
                  onPreview={(sectionId) => void guarded(() => model.render([sectionId]))}
                  onAcceptQa={(segmentId, accepted) => void model.acceptQa(segmentId, accepted)}
                  onSelectSegment={reveal}
                />
              ) : (
                <Timeline
                  project={project}
                  state={state}
                  target={target}
                  selection={selection}
                  disabled={disabled}
                  pxPerSec={zoom.pxPerSec}
                  fit={zoom.fit}
                  speakers={speakers}
                  findings={current?.findings}
                  onFinding={showReview}
                  playhead={playhead}
                  flashing={player.flashing}
                  generation={rowContext.generation}
                  onSeek={seek}
                  onWheel={zoom.onWheel}
                  onSelect={(next) => {
                    select(next);
                    setReviewing(false);
                    setHideInspector(false);
                  }}
                  onSelectSegment={(sectionId, id, extend) => {
                    reveal(sectionId, id, extend);
                    setReviewing(false);
                    setHideInspector(false);
                  }}
                  onJump={goToLine}
                  onEdit={model.edit}
                />
              )}
            </EditorPanes>
            <TransportBar
              disabled={disabled}
              inserts={source?.studio ? STUDIO_INSERTS : undefined}
              onInsert={insert}
              onSplit={split}
              zoom={view === 'timeline' ? zoom : undefined}
            >
              <PlaybackControls player={player} />
              <Overview
                player={player}
                speakers={speakers}
                target={target}
                onSeek={(time) => {
                  seek(time);
                  const entry = player.entries.find((item) => time >= item.start && time < item.end);
                  if (entry?.segmentId) selectSegment(entry.sectionId, entry.segmentId, false);
                  setPanel(undefined);
                }}
              />
            </TransportBar>
            {conversation && (
              <ClipPicker
                visible={picking}
                conversationId={conversation.id}
                workspace={conversation.workspace}
                initialPath={project.sourceAudio}
                onCancel={() => setPicking(false)}
                onPick={(choice) => {
                  setPicking(false);
                  insertAtSelection({ ...newSegment(project, 'clip'), type: 'clip', ...choice } as ListeningSegment);
                }}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
