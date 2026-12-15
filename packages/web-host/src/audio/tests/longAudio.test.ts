/** Opt-in real FFmpeg long-file gate; all transcription responses are local fixtures. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { MultimodalTranscriber } from '../providers/transcription.js';
import { media, runProcess } from '../providers/media.js';
import { formatTranscript } from '../formats.js';

it.runIf(process.env.AIONUI_AUDIO_LONG_TEST === '1')(
  'processes an actual recording longer than one hour using FFmpeg and mocked model responses',
  async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'audio-hour-'));
    const started = Date.now();
    try {
      const source = path.join(directory, 'hour.mp3');
      const signal = AbortSignal.timeout(160000);
      await runProcess(
        process.env.AIONUI_FFMPEG ?? 'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          '-n',
          '-f',
          'lavfi',
          '-i',
          'anullsrc=r=24000:cl=mono',
          '-t',
          '3601',
          '-codec:a',
          'libmp3lame',
          '-b:a',
          '48k',
          source,
        ],
        signal
      );
      const duration = await media.probe(source, signal);
      let requests = 0;
      let bytes = 0;
      const chunks: number[] = [];
      const transcriber = new MultimodalTranscriber(async (file) => {
        requests++;
        bytes += (await readFile(file)).length;
        return JSON.stringify({ segments: [{ text: '測試段落' + requests, startSecond: 0.1, endSecond: 1 }] });
      });
      const result = await transcriber.transcribe({
        source,
        directory,
        duration,
        model: { id: 'fixture/audio', name: 'Fixture', parameters: ['max_tokens'], reasoning: [], audioInput: true },
        language: 'yue-Hant-HK',
        signal,
        progress: async (_completed, _total, usage) => {
          chunks.push(usage.chunk);
        },
      });
      expect(duration).toBeGreaterThan(3600);
      expect({ requests, segments: result.segments.length, lastStart: result.segments.at(-1)?.startSecond }).toEqual({
        requests: 13,
        segments: 13,
        lastStart: 3600.1,
      });
      expect(chunks).toHaveLength(13);
      const srt = formatTranscript('srt', result.segments);
      assert(srt.includes('01:00:00,100'));
      const report = {
        inputDurationSeconds: duration,
        inputBytes: (await readFile(source)).length,
        requests,
        bytesSentToFixture: bytes,
        outputCues: result.segments.length,
        outputLastEnd: result.segments.at(-1)?.endSecond,
        elapsedSeconds: (Date.now() - started) / 1000,
        liveInference: false,
      };
      if (process.env.AIONUI_AUDIO_LONG_REPORT)
        await writeFile(process.env.AIONUI_AUDIO_LONG_REPORT, JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  180000
);
