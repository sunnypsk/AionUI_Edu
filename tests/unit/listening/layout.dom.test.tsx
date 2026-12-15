import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { QaPanel } from '@/renderer/pages/listening/panels/QaPanel';
import { ReplacementPanel } from '@/renderer/pages/listening/script/replacement/ReplacementPanel';
import type { AudioTaskView } from '@/common/types/platform/audioTools';
import ListeningPage from '@/renderer/pages/listening';
import { listeningPagePath } from '@/renderer/pages/listening/route';

const transport = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/common/adapter/httpBridge', async (original) => ({
  ...(await original<object>()),
  httpRequest: transport.request,
}));
vi.mock('@/renderer/pages/conversation/utils/conversationCache', () => ({
  getConversationOrNull: async () => ({ id: 'c1', type: 'codex', extra: { workspace: '/ws' } }),
}));

const project = {
  version: 1,
  title: '中三聆聽',
  defaults: { voice: 'HiuMaan', rate: '+0%', volume: '+0%', pitch: '+0Hz' },
  lexicon: [],
  sections: [
    {
      id: 'part1',
      plays: 1,
      gapBetweenPlays: 5,
      gapAfter: 3,
      segments: [
        { id: 'a', type: 'speech', text: '第一句' },
        { id: 'b', type: 'speech', text: '第二句' },
        { id: 'c', type: 'pause', seconds: 3 },
      ],
    },
  ],
};

const show = async () => {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <MemoryRouter initialEntries={[listeningPagePath('c1', 'listening/unit.listening.json')]}>
        <Routes>
          <Route path='/conversation/:id/listening' element={<ListeningPage />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>
  );
  await screen.findByDisplayValue('第一句');
};
const row = (id: string) => document.querySelector(`[data-script-row="${id}"]`) as HTMLElement;
const inspector = () => screen.getByRole('complementary', { name: 'messages.listening.inspector.title' });
const order = () =>
  [...document.querySelectorAll('[data-selected]')].map((node) => node.getAttribute('data-script-row'));

describe('editor layout and selection', () => {
  beforeEach(() => {
    transport.request.mockReset().mockImplementation(async (_method: string, path: string) =>
      String(path).startsWith('/api/edu/audio/listening')
        ? {
            path: 'listening/unit.listening.json',
            revision: 'r1',
            project,
            qaThreshold: 0.9,
            segments: {},
            tasks: [],
          }
        : {}
    );
  });
  afterEach(cleanup);

  it('shows project defaults and the lexicon when nothing is selected', async () => {
    await show();
    expect(within(inspector()).getByLabelText('messages.listening.fields.defaultVoice')).toBeTruthy();
    expect(within(inspector()).getByText('messages.listening.lexicon.title')).toBeTruthy();
  });

  it('resizes and hides the inspector without losing a selected line', async () => {
    await show();
    fireEvent.click(row('b'));
    const handle = screen.getByRole('separator', { name: 'messages.listening.inspector.title' });
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(handle.getAttribute('aria-valuenow')).toBe('336');
    const button = screen.getByRole('button', { name: 'messages.listening.inspector.title' });
    fireEvent.click(button);
    expect(handle.parentElement?.dataset.hidden).toBe('true');
    fireEvent.click(button);
    expect(handle.parentElement?.dataset.hidden).toBe('false');
    expect(row('b').dataset.selected).toBe('true');
  });
  it('opens a timeline issue, compares words and prepares an original source range without applying', async () => {
    const finding = {
      kind: 'wording',
      detail: 'Wrong color',
      suggestion: 'Re-record',
      expected: 'green umbrella',
      heard: 'purple umbrella',
      segmentId: 'clip',
      start: 2,
      end: 3,
      sourceRange: { start: 11, end: 12 },
    };
    const clip = { id: 'clip', type: 'clip', path: 'original.wav', start: 10, end: 15 };
    const state = {
      path: 'listening/unit.listening.json',
      revision: 'r1',
      project: {
        ...project,
        sections: [{ ...project.sections[0], segments: [...project.sections[0].segments, clip] }],
      },
      qaThreshold: 0.9,
      segments: {},
      tasks: [
        {
          id: 'mix',
          kind: 'track',
          projectRevision: 'r1',
          status: 'completed',
          findings: [finding, { kind: 'pace', detail: 'Fast pace', suggestion: 'Slow down', start: 2.1, end: 2.5 }],
          files: [],
          warnings: [],
          qaIssues: 2,
        },
      ],
    };
    transport.request.mockImplementation(async (_method: string, path: string) =>
      path.startsWith('/api/edu/audio/listening') ? state : {}
    );
    await show();
    fireEvent.click(screen.getByText('messages.listening.view.timeline'));
    const marker = screen.getByRole('button', { name: /Wrong color/ });
    expect(marker.style.top).not.toBe(screen.getByRole('button', { name: /Fast pace/ }).style.top);
    fireEvent.click(marker);
    expect(screen.getByText('green').tagName).toBe('MARK');
    expect(screen.getByText('purple').tagName).toBe('MARK');
    fireEvent.click(screen.getByText('messages.listening.review.replace'));
    expect(row('clip').dataset.selected).toBe('true');
    expect(await screen.findByDisplayValue('green umbrella')).toBeTruthy();
    expect(screen.getByText('messages.listening.replace.preview').closest('button')?.disabled).toBe(false);
    expect(screen.queryByText('messages.listening.replace.apply')).toBeNull();
  });
  it('selects a script row and summarizes it in the inspector', async () => {
    await show();
    fireEvent.click(row('b'));
    expect(row('b').getAttribute('data-selected')).toBe('true');
    expect(within(inspector()).getByText('messages.listening.types.speech')).toBeTruthy();
  });

  it('extends the selection contiguously with shift-click', async () => {
    await show();
    fireEvent.click(row('a'));
    fireEvent.click(row('c'), { shiftKey: true });
    expect(['a', 'b', 'c'].map((id) => row(id).getAttribute('data-selected'))).toEqual(['true', 'true', 'true']);
    expect(within(inspector()).getByText('messages.listening.inspector.multiple')).toBeTruthy();
  });

  it('keeps the selection across views and edits the selected line in the timeline inspector', async () => {
    await show();
    fireEvent.click(row('b'));
    fireEvent.click(screen.getByText('messages.listening.view.timeline'));
    expect(within(inspector()).getByDisplayValue('第二句')).toBeTruthy();
    fireEvent.click(screen.getByText('messages.listening.view.script'));
    expect(row('b').getAttribute('data-selected')).toBe('true');
  });

  it('inserts a pause after the selected row', async () => {
    await show();
    fireEvent.click(row('a'));
    fireEvent.click(screen.getByRole('button', { name: 'messages.listening.insert.pause' }));
    expect(order()).toHaveLength(4);
    expect(order().slice(0, 1)).toEqual(['a']);
    expect(order()[1]).toMatch(/^pause-/);
  });

  it('keeps fields editable while an autosave is in flight', async () => {
    let release: (value: unknown) => void = () => {};
    transport.request.mockImplementation(async (method: string, path: string, body?: { project: unknown }) => {
      if (!String(path).startsWith('/api/edu/audio/listening')) return {};
      if (method === 'PUT')
        return new Promise((resolve) => {
          release = () =>
            resolve({ path, revision: 'r2', project: body!.project, qaThreshold: 0.9, segments: {}, tasks: [] });
        });
      return {
        path: 'listening/unit.listening.json',
        revision: 'r1',
        project,
        qaThreshold: 0.9,
        segments: {},
        tasks: [],
      };
    });
    await show();
    fireEvent.change(screen.getByDisplayValue('第一句'), { target: { value: '第一句。' } });
    await waitFor(() => expect(screen.getByText('messages.listening.save.saving')).toBeTruthy(), { timeout: 3000 });
    expect(screen.getByDisplayValue('第一句。')).not.toBeDisabled();
    release(undefined);
    expect(await screen.findByText('messages.listening.save.saved')).toBeTruthy();
  });

  it('deletes a dragged range and splits at the playhead from the keyboard in the timeline', async () => {
    const withClip = {
      ...project,
      sections: [
        {
          ...project.sections[0],
          segments: [
            { id: 'k', type: 'clip', path: 'audio/source.mp3', start: 0, end: 10 },
            { id: 'c', type: 'pause', seconds: 3 },
          ],
        },
      ],
    };
    transport.request.mockImplementation(async (method: string, path: string, body?: { project: unknown }) =>
      String(path).startsWith('/api/edu/audio/listening')
        ? {
            path: 'listening/unit.listening.json',
            revision: method === 'PUT' ? 'r2' : 'r1',
            project: method === 'PUT' ? body!.project : withClip,
            qaThreshold: 0.9,
            segments: {},
            tasks: [],
          }
        : {}
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false }))
    );
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <MemoryRouter initialEntries={[listeningPagePath('c1', 'listening/unit.listening.json')]}>
          <Routes>
            <Route path='/conversation/:id/listening' element={<ListeningPage />} />
          </Routes>
        </MemoryRouter>
      </SWRConfig>
    );
    fireEvent.click(await screen.findByText('messages.listening.view.timeline'));
    const clip = () => document.querySelector('[data-block]') as HTMLElement;
    // Default zoom is 40 px/s: drag from 1 s to 2 s of the clip, then delete that range.
    fireEvent.mouseDown(clip().querySelector('[data-body]')!, { button: 0, clientX: 40 });
    fireEvent.mouseMove(window, { clientX: 80 });
    fireEvent.mouseUp(window, { clientX: 80 });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    const clips = () =>
      [...document.querySelectorAll('[data-kind="clip"]')].map((node) => (node as HTMLElement).style.width);
    expect(clips()).toEqual(['40px', '320px']);
    // Seek to 5 s (200 px) on the ruler and split there.
    fireEvent.mouseDown(document.querySelector('[class*="ruler"]')!, { clientX: 200 });
    fireEvent.keyDown(document.body, { key: 's' });
    expect(clips()).toEqual(['40px', '160px', '160px']);
    vi.unstubAllGlobals();
  });

  it('inserts at the playhead in the timeline when nothing is selected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false }))
    );
    await show();
    fireEvent.click(screen.getByText('messages.listening.view.timeline'));
    // '第一句' and '第二句' are estimated at 0.66 s each (26.4 px at 40 px/s); seek into the second line's later half.
    fireEvent.mouseDown(document.querySelector('[class*="ruler"]')!, { clientX: 48 });
    fireEvent.click(screen.getByRole('button', { name: 'messages.listening.insert.pause' }));
    fireEvent.click(screen.getByText('messages.listening.view.script'));
    expect(order().slice(0, 2)).toEqual(['a', 'b']);
    expect(order()[2]).toMatch(/^pause-/);
    vi.unstubAllGlobals();
  });

  it('inserts at the end of the first section when nothing is selected', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'messages.listening.insert.chime' }));
    expect(order()[3]).toMatch(/^chime-/);
  });
});

describe('teacher review of Codex suggestions', () => {
  afterEach(cleanup);
  const task: AudioTaskView = {
    id: 'job',
    kind: 'locate',
    createdAt: 1,
    updatedAt: 1,
    projectRevision: 'r1',
    completedChunks: 1,
    totalChunks: 1,
    warnings: [],
    files: [],
    status: 'completed',
    matches: [{ start: 1, end: 2 }],
  };
  it('offers suggested ranges for preview without applying and discards stale results', async () => {
    const onPreview = vi.fn(async () => undefined);
    const onApply = vi.fn(async () => true);
    const props = {
      clip: { type: 'clip' as const, id: 'source', start: 0, end: 5, path: 'original.mp3' },
      sourceUrl: '/original.mp3',
      tasks: [task],
      revision: 'r1',
      dirty: false,
      disabled: false,
      defaultVoice: 'HiuMaan' as const,
      fileUrl: () => undefined,
      onApply,
      onPreview,
      onCancel: vi.fn(),
      phrase: '2025',
      onLocate: vi.fn(async () => task.id),
    };
    const view = render(<ReplacementPanel {...props} />);
    fireEvent.click(screen.getByText('messages.listening.review.locate'));
    expect(props.onLocate).toHaveBeenCalledWith('source', '2025');
    fireEvent.click(await screen.findByText('0:01.0–0:02.0'));
    fireEvent.change(screen.getByLabelText('messages.listening.replace.text'), { target: { value: '2026' } });
    fireEvent.click(screen.getByText('messages.listening.replace.preview'));
    await waitFor(() =>
      expect(onPreview).toHaveBeenCalledWith({ clipId: 'source', text: '2026', voice: 'HiuMaan', start: 1, end: 2 })
    );
    expect(onApply).not.toHaveBeenCalled();
    view.rerender(<ReplacementPanel {...props} revision='r2' />);
    expect(screen.queryByText('0:01.0–0:02.0')).toBeNull();
    expect(screen.getByText('messages.listening.replace.stale')).toBeTruthy();
  });
  it('links findings to the correct render and keeps their decisions independent of line QA', () => {
    const onDecision = vi.fn(),
      onAccept = vi.fn(),
      onJump = vi.fn();
    const current: AudioTaskView = {
      ...task,
      kind: 'track',
      files: [{ format: 'mp3', path: 'audio/track.mp3' }],
      findings: [{ kind: 'pace', detail: 'Fast', suggestion: 'Slow down', start: 2, end: 4, segmentId: 'line' }],
    };
    const props = {
      state: { path: 'project', revision: 'r1', tasks: [current], segments: {}, qaThreshold: 0.9 },
      disabled: false,
      onAccept,
      onDecision,
      onJump,
      fileUrl: (path: string) => '/' + path,
    };
    const view = render(<QaPanel {...props} current={current} />);
    expect(screen.getByText(/Fast/)).toBeTruthy();
    fireEvent.click(screen.getByText('messages.listening.actions.jump'));
    expect(onJump).toHaveBeenCalledWith('line');
    fireEvent.click(screen.getByText('messages.listening.review.confirm'));
    fireEvent.click(screen.getByText('messages.listening.review.dismiss'));
    expect(onDecision.mock.calls).toEqual([
      ['job', 0, 'confirmed'],
      ['job', 0, 'dismissed'],
    ]);
    expect(onAccept).not.toHaveBeenCalled();
    view.rerender(<QaPanel {...props} />);
    expect(screen.queryByText(/Fast/)).toBeNull();
  });
});
