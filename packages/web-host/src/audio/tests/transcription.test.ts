import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultimodalTranscriber, type TranscriptionOptions } from '../providers/transcription.js';
import type { MediaServices } from '../providers/media.js';

describe('segmented multimodal transcription', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'audio-transcribe-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  const options = (directory: string, duration: number): TranscriptionOptions => ({
    source: 'source.wav',
    directory,
    duration,
    model: {
      id: 'gpt-6.3-astra',
      name: 'Astra',
      audioInput: true,
      parameters: ['max_tokens', 'response_format'],
      reasoning: ['low'],
    },
    language: 'yue-Hant-HK',
    signal: new AbortController().signal,
    progress: vi.fn(),
  });
  it('handles more than one hour with two in-flight chunks, ordered output and per-chunk usage', async () => {
    let active = 0;
    let peak = 0;
    let release!: () => void;
    const firstPair = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ranges: [number, number][] = [];
    const files: MediaServices = {
      probe: vi.fn(),
      chunk: async (_source, file, start, duration) => {
        ranges.push([start, duration]);
        await writeFile(file, String(start));
      },
    };
    const infer = vi.fn(async (file: string) => {
      active++;
      peak = Math.max(peak, active);
      if (active === 2) release();
      await firstPair;
      const start = Number(await readFile(file, 'utf8'));
      active--;
      return JSON.stringify({ segments: [{ text: '段落' + start, startSecond: 0, endSecond: 0.5 }] });
    });
    const input = options(directory, 3601);
    const result = await new MultimodalTranscriber(infer, files).transcribe(input);
    expect(result.segments).toHaveLength(13);
    expect(result.segments.at(-1)).toMatchObject({ text: '段落3600', startSecond: 3600, endSecond: 3600.5 });
    expect({ requests: infer.mock.calls.length, peak, first: ranges[0], last: ranges.at(-1) }).toEqual({
      requests: 13,
      peak: 2,
      first: [0, 302],
      last: [3600, 1],
    });
    expect(input.progress).toHaveBeenCalledTimes(13);
  });
  const files: MediaServices = {
    probe: vi.fn(),
    chunk: async (_source, file, start) => writeFile(file, String(start)),
  };
  it.each(['AUDIO_CONTENT_FILTERED', 'AUDIO_CODEX_FAILED', 'AUDIO_RATE_LIMITED', 'AUDIO_MODEL_UNSUPPORTED'])(
    'does not retry or switch providers after %s',
    async (code) => {
      const infer = vi.fn().mockRejectedValue(new Error(code));
      await expect(new MultimodalTranscriber(infer, files).transcribe(options(directory, 12))).rejects.toThrow(code);
      expect(infer).toHaveBeenCalledTimes(1);
    }
  );
  it.each([
    ['{', 'AUDIO_RESPONSE_INVALID'],
    ['{"segments":[]}', 'AUDIO_NO_SPEECH'],
  ])('rejects unusable output %s', async (answer, code) => {
    const infer = vi.fn().mockResolvedValue(answer);
    await expect(new MultimodalTranscriber(infer, files).transcribe(options(directory, 12))).rejects.toThrow(code);
  });
  it('keeps later successful ranges, clamps timings and preserves Cantonese instructions', async () => {
    const infer = vi.fn(async (file: string) => {
      if ((await readFile(file, 'utf8')) === '0') throw new Error('AUDIO_CONTENT_FILTERED');
      return JSON.stringify({ segments: [{ text: '下一段', startSecond: 0, endSecond: 9 }] });
    });
    const result = await new MultimodalTranscriber(infer, files).transcribe(options(directory, 302));
    expect(infer).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Hong Kong Cantonese'),
      expect.anything()
    );
    expect(result.segments).toEqual([{ text: '下一段', startSecond: 300, endSecond: 302 }]);
    expect(result.issues).toEqual([{ code: 'AUDIO_CONTENT_FILTERED', startSecond: 0, endSecond: 300 }]);
  });
});
