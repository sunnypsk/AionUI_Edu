import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listeningProjectSchema,
  type ListeningTimeline,
} from '../../../../../desktop/src/common/types/platform/listeningProject.ts';
import { reviewMix } from '../editing/review.js';
import type { TrackMedia } from '../ffmpeg.js';
import { layoutTimeline, sequenceTrack } from '../../../../../desktop/src/common/types/platform/listeningTimeline.ts';
import { generateSegments, renderTrack, SEGMENT_CACHE, type TrackServices } from '../render.js';

/** Fake media: every piece is a text file whose content encodes its duration. */
const fakeMedia = (): TrackMedia => ({
  probe: async (file) => {
    const content = await readFile(file, 'utf8');
    const match = /^(?:silence|clip):([\d.]+)/.exec(content);
    if (match) return Number(match[1]);
    if (content.startsWith('source')) return 60;
    if (content.startsWith('track:')) return content.split('\n').length - 1;
    return 2;
  },
  silence: async (file, seconds) => writeFile(file, `silence:${seconds}`),
  tone: async (file, preset) => writeFile(file, `tone:${preset}`),
  decode: async (source, file, _signal, window) =>
    writeFile(file, window ? `clip:${window.end - window.start}` : `decoded:${await readFile(source, 'utf8')}`),
  assemble: async (pieces, file) =>
    writeFile(file, `track:\n${(await Promise.all(pieces.map((piece) => readFile(piece, 'utf8')))).join('\n')}`),
});

describe('listening track rendering', () => {
  let root: string;
  let workspace: string;
  let run = 0;
  let speak: ReturnType<typeof vi.fn<TrackServices['speak']>>;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'listening-render-'));
    workspace = path.join(root, 'workspace');
    await mkdir(workspace);
    speak = vi.fn<TrackServices['speak']>(async (options) => {
      await writeFile(options.output, `tts:${options.voice}:${options.text}`);
      return { segments: [{ text: options.text!, startSecond: 0.1, endSecond: 1.9 }] };
    });
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const render = async (
    sections: unknown[],
    extra: {
      listener?: TrackServices['listener'];
      lexicon?: unknown[];
      onlySections?: string[];
      transcribe?: TrackServices['transcribe'];
    } = {}
  ) => {
    const directory = path.join(root, `work-${run++}`);
    await mkdir(directory);
    const progress = vi.fn(async () => {});
    const result = await renderTrack({
      project: listeningProjectSchema.parse({ version: 1, title: '單元二', lexicon: extra.lexicon, sections }),
      onlySections: extra.onlySections,
      workspace,
      directory,
      signal: new AbortController().signal,
      services: { media: fakeMedia(), speak, transcribe: extra.transcribe, listener: extra.listener },
      progress,
    });
    const read = (name: string) => readFile(path.join(directory, name), 'utf8');
    return { result, read, progress };
  };
  const dialogue = [
    {
      id: 'part1',
      plays: 2,
      gapBetweenPlays: 5,
      segments: [
        { id: 'a', type: 'speech', voice: 'WanLung', text: '請重新排隊。' },
        { id: 'b', type: 'speech', text: '好的。' },
      ],
    },
    { id: 'end', segments: [{ id: 'c', type: 'chime', preset: 'end' }] },
  ];

  it('maps a repeated clip to source seconds and never invents script or cross-cut replacements', async () => {
    const project = listeningProjectSchema.parse({
      version: 1,
      title: 'Review',
      sections: [
        {
          id: 's',
          plays: 2,
          gapBetweenPlays: 1,
          segments: [
            {
              id: 'c',
              type: 'clip',
              path: 'source.mp3',
              start: 20,
              end: 24,
              transcript: { source: 'teacher', verified: true, text: 'The green umbrella' },
            },
          ],
        },
      ],
    });
    const finding = {
      kind: 'wording',
      detail: 'Wrong color',
      suggestion: 'Change it',
      expected: 'green',
      heard: 'purple',
    };
    const listener = {
      cut: vi.fn(),
      infer: async () =>
        JSON.stringify({
          findings: [
            { ...finding, start: 0.5, end: 1, expected: 'invented' },
            { ...finding, start: 3.8, end: 4.1 },
            { ...finding, start: 6.5, end: 7 },
          ],
        }),
    };
    const result = await reviewMix(
      { listener, file: 'track.mp3', directory: root, signal: new AbortController().signal },
      project,
      [
        { sectionId: 's', segmentId: 'c', type: 'clip', play: 1, start: 0, end: 4 },
        { sectionId: 's', type: 'gap', play: 1, start: 4, end: 5 },
        { sectionId: 's', segmentId: 'c', type: 'clip', play: 2, start: 5, end: 9 },
      ],
      9
    );
    expect(result.incomplete).toBe(false);
    expect(result.findings[0]).not.toHaveProperty('expected');
    expect(result.findings[1]).not.toHaveProperty('sourceRange');
    expect(result.findings[2]).toMatchObject({
      expected: 'green',
      heard: 'purple',
      sourceRange: { start: 21.5, end: 22 },
    });
  });

  it('checks the assembled audio, maps findings to the timeline and keeps the mix unchanged', async () => {
    const finding = { start: 0.2, end: 0.8, kind: 'splice', detail: 'Click', suggestion: 'Trim near silence' };
    const cut = vi.fn(async () => {});
    const infer = vi.fn(async () => JSON.stringify({ findings: [finding] }));
    const { result, read } = await render(dialogue, { transcribe: async () => '', listener: { infer, cut } });
    expect(cut).toHaveBeenCalledWith(
      expect.stringContaining('track.mp3'),
      expect.any(String),
      0,
      result.durationSeconds,
      expect.anything()
    );
    expect(result.findings).toEqual([{ ...finding, segmentId: 'a' }]);
    expect(JSON.parse(await read('review.json'))).toEqual({ findings: result.findings, incomplete: false });
    expect(await read('track.mp3')).toMatch(/^track:/);
  });
  it('keeps the MP3 on invalid mix results and skips the review when verification is disabled', async () => {
    const listener = { infer: vi.fn(async () => '{}'), cut: vi.fn(async () => {}) };
    const { result, read } = await render(dialogue, { transcribe: async () => 'speech', listener });
    expect(result.warnings).toContain('AUDIO_QA_INCOMPLETE');
    expect(await read('track.mp3')).toMatch(/^track:/);
    await render(dialogue, { listener });
    expect(listener.infer).toHaveBeenCalledTimes(1);
  });
  it('assembles plays, gaps and speakers in order with offset subtitles in script wording', async () => {
    const synthesize = speak.getMockImplementation()!;
    let release!: () => void;
    const secondFinished = new Promise<void>((resolve) => {
      release = resolve;
    });
    const completion: string[] = [];
    speak.mockImplementation(async (options) => {
      if (options.voice === 'WanLung') await secondFinished;
      const result = await synthesize(options);
      completion.push(options.voice);
      if (options.voice === 'HiuMaan') release();
      return result;
    });
    const { result, read } = await render(dialogue, { lexicon: [{ match: '重新', speak: '蟲新' }] });
    expect(completion).toEqual(['HiuMaan', 'WanLung']);
    expect(speak.mock.calls.map(([options]) => [options.voice, options.text])).toEqual(
      expect.arrayContaining([
        ['WanLung', '請蟲新排隊。'],
        ['HiuMaan', '好的。'],
      ])
    );
    expect(speak).toHaveBeenCalledTimes(2);
    expect(await read('track.mp3')).toContain('decoded:tts:WanLung:請蟲新排隊。\ndecoded:tts:HiuMaan:好的。');
    const timeline = JSON.parse(await read('timeline.json')) as ListeningTimeline;
    expect(timeline.entries.map((entry) => [entry.type, entry.segmentId ?? null, entry.start, entry.end])).toEqual([
      ['speech', 'a', 0, 2],
      ['speech', 'b', 2, 4],
      ['gap', null, 4, 9],
      ['speech', 'a', 9, 11],
      ['speech', 'b', 11, 13],
      ['gap', null, 13, 16],
      ['chime', 'c', 16, 18],
    ]);
    const srt = await read('track.srt');
    expect(srt).toContain('00:00:00,100 --> 00:00:01,900\n請重新排隊。');
    expect(srt).toContain('00:00:09,100 --> 00:00:10,900\n請重新排隊。');
    expect(srt).not.toContain('蟲新');
    expect(result.files.map((file) => path.basename(file))).toEqual([
      'track.mp3',
      'track.srt',
      'timeline.json',
      'script.txt',
    ]);
    expect(result.warnings).toEqual(['AUDIO_QA_SKIPPED']);
  });

  it('re-synthesizes only changed speech on later renders', async () => {
    await render(dialogue);
    expect(speak).toHaveBeenCalledTimes(2);
    await render(dialogue);
    expect(speak).toHaveBeenCalledTimes(2);
    const edited = structuredClone(dialogue);
    edited[0].segments[1] = { id: 'b', type: 'speech', text: '明白。' };
    const { progress } = await render(edited);
    expect(speak).toHaveBeenCalledTimes(3);
    expect(speak.mock.calls[2][0].text).toBe('明白。');
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    const cached = await readdir(path.join(workspace, ...SEGMENT_CACHE.split('/')));
    expect(cached.filter((name) => name.endsWith('.mp3'))).toHaveLength(3);
    expect(cached.some((name) => name.endsWith('.tmp'))).toBe(false);
    // The fake media probes every synthesized file as 2 seconds.
    const metas = cached.filter((name) => name.endsWith('.meta.json'));
    expect(metas).toHaveLength(3);
    const directory = path.join(workspace, ...SEGMENT_CACHE.split('/'));
    expect(JSON.parse(await readFile(path.join(directory, metas[0]), 'utf8'))).toEqual({ duration: 2 });
  });
  it('shares immutable takes across simultaneous previews and renders', async () => {
    const [first, second] = await Promise.all([render(dialogue), render(dialogue)]);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(await first.read('track.mp3')).toBe(await second.read('track.mp3'));
  });

  it('reports misheard speech and reuses cached QA transcripts', async () => {
    const transcribe = vi.fn<NonNullable<TrackServices['transcribe']>>(async (source) =>
      (await readFile(source, 'utf8')).includes('好的') ? '好嘅' : '請重新排隊'
    );
    const first = await render(dialogue, { transcribe });
    expect(first.result).toMatchObject({ qaIssues: 1, warnings: [] });
    expect(JSON.parse(await first.read('qa.json'))).toEqual([
      { segmentId: 'b', expected: '好的。', heard: '好嘅', similarity: 0.5 },
    ]);
    await render(dialogue, { transcribe });
    expect(transcribe).toHaveBeenCalledTimes(2);
  });

  it('omits QA readings the teacher accepted', async () => {
    const transcribe = vi.fn<NonNullable<TrackServices['transcribe']>>(async (source) =>
      (await readFile(source, 'utf8')).includes('好的') ? '好嘅' : '請重新排隊'
    );
    await render(dialogue, { transcribe });
    const directory = path.join(workspace, ...SEGMENT_CACHE.split('/'));
    for (const name of (await readdir(directory)).filter((item) => item.endsWith('.qa.json'))) {
      const record = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
      await writeFile(path.join(directory, name), JSON.stringify({ ...record, accepted: true }));
    }
    const { result, read } = await render(dialogue, { transcribe });
    expect(result.qaIssues).toBe(0);
    expect(JSON.parse(await read('qa.json'))).toEqual([]);
  });

  it('keeps rendering when one QA transcription fails', async () => {
    const transcribe = vi.fn<NonNullable<TrackServices['transcribe']>>(async () => {
      throw new Error('AUDIO_PROVIDER_FAILED');
    });
    const { result } = await render(dialogue, { transcribe });
    expect(result).toMatchObject({ qaIssues: 0, warnings: ['AUDIO_QA_INCOMPLETE'] });
  });

  it('reuses a window of an uploaded recording and rejects windows past its end', async () => {
    await writeFile(path.join(workspace, 'old.mp3'), 'source');
    const clip = (end: number) => [
      { id: 'ref', segments: [{ id: 'k', type: 'clip', path: 'old.mp3', start: 10, end }] },
    ];
    const { result } = await render(clip(25));
    expect(result.durationSeconds).toBe(1);
    await expect(render(clip(61))).rejects.toMatchObject({
      message: 'AUDIO_PROJECT_INVALID',
      details: ['k.end: beyond the end of old.mp3'],
    });
  });

  it('renders only the requested sections', async () => {
    const { read } = await render(dialogue, { onlySections: ['end'] });
    expect(speak).not.toHaveBeenCalled();
    expect((JSON.parse(await read('timeline.json')) as ListeningTimeline).entries).toHaveLength(1);
    expect(await read('script.txt')).not.toContain('好的');
  });

  it('writes the same timeline the editor lays out from measured durations', async () => {
    const { read } = await render(dialogue);
    const project = listeningProjectSchema.parse({ version: 1, title: '單元二', sections: dialogue });
    // The fake media probes every speech and chime piece as 2 seconds.
    const expected = layoutTimeline(sequenceTrack(project), project, () => 2).entries.map(
      ({ estimated: _estimated, ...entry }) => entry
    );
    expect((JSON.parse(await read('timeline.json')) as ListeningTimeline).entries).toEqual(expected);
  });

  it('generates and checks only the requested lines without assembling a track', async () => {
    const directory = path.join(root, `work-${run++}`);
    await mkdir(directory);
    const media = fakeMedia();
    const assemble = vi.spyOn(media, 'assemble');
    const transcribe = vi.fn<NonNullable<TrackServices['transcribe']>>(async () => '請重新排隊。');
    const result = await generateSegments(
      {
        project: listeningProjectSchema.parse({ version: 1, title: '單元二', sections: dialogue }),
        workspace,
        directory,
        signal: new AbortController().signal,
        services: { media, speak, transcribe },
        progress: async () => {},
      },
      ['a']
    );
    expect(result.warnings).toEqual([]);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0].text).toBe('請重新排隊。');
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(assemble).not.toHaveBeenCalled();
    const cached = await readdir(path.join(workspace, ...SEGMENT_CACHE.split('/')));
    expect(cached.filter((name) => !name.endsWith('.tmp')).toSorted()).toEqual(
      expect.arrayContaining([expect.stringMatching(/\.mp3$/), expect.stringMatching(/\.meta\.json$/)])
    );
    expect(cached.filter((name) => name.endsWith('.mp3'))).toHaveLength(1);
  });
});
