import path from 'node:path';
import { audioError } from '../../types.js';
import type { AudioIssue } from '../../../../../desktop/src/common/types/platform/audioTools.ts';
import type { AnalysisOptions } from '../analyze.js';
import { MAX_REGIONS, type Region } from '../structure.js';
import { readPaper } from '../../providers/codex/listen.js';

const round = (n: number) => Number(n.toFixed(3));
/** Use the full recording for context, preserving missing or unreliable windows as original clips. */
export async function analyzePaper(
  options: Pick<AnalysisOptions, 'services' | 'signal' | 'directory' | 'progress'>,
  source: string,
  duration: number,
  warnings: Set<string>
) {
  const { services, signal, directory } = options;
  const { infer, language, hints } = services.paper!;
  const regions: Region[] = [];
  const issues: AudioIssue[] = [];
  const window = 240;
  const count = Math.ceil(duration / window);
  await options.progress(0, count + 1);
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted();
    const start = i * window,
      end = Math.min(start + window, duration);
    const file = path.join(directory, 'paper-' + i + '.mp3');
    try {
      await services.cut(source, file, start, end - start, signal);
      const passages = await readPaper(infer, file, signal, end - start, language, hints);
      let cursor = start;
      const batch: Region[] = [];
      for (const p of passages) {
        const from = round(Math.max(cursor, start + p.start)),
          to = round(Math.min(end, start + p.end));
        if (to <= from || start + p.start < cursor - 0.25 || start + p.end > end + 0.5)
          throw new Error('AUDIO_RESPONSE_INVALID');
        const text = p.text.trim();
        const { start: _start, end: _end, text: _text, ...info } = p;
        batch.push({
          start: from,
          end: to,
          info,
          ...(text ? { text, cues: [{ text, startSecond: from, endSecond: to }] } : {}),
        });
        cursor = to;
      }
      regions.push(...batch);
    } catch (error) {
      signal.throwIfAborted();
      const code = audioError(error);
      warnings.add('AUDIO_ANALYSIS_TRANSCRIPT_INCOMPLETE');
      issues.push({ code, startSecond: start, endSecond: end });
      regions.push({ start, end, warnings: [code] });
    }
    await options.progress(i + 1, count + 1);
  }
  // Respect the project segment budget even on dense papers. Retain timings for editing merged turns.
  const stride = Math.ceil(regions.length / MAX_REGIONS);
  const blocks: Region[] = [];
  for (let i = 0; i < regions.length; i += stride) {
    const group = regions.slice(i, i + stride);
    if (group.length === 1) {
      blocks.push(group[0]);
      continue;
    }
    const text = group
      .map((r) => r.text)
      .filter(Boolean)
      .join('\n');
    const block: Region = {
      start: group[0].start,
      end: group[group.length - 1].end,
      original: true,
      warnings: [...new Set(group.flatMap((r) => r.warnings ?? []))],
      note: [...new Set(group.map((r) => r.info?.label).filter(Boolean))].join(' · ').slice(0, 200),
    };
    if (text.length <= 50000) {
      block.text = text;
      block.cues = group.flatMap((r) => r.cues ?? []);
    }
    blocks.push(block);
  }
  return { regions: blocks, passages: regions, issues, total: count + 1 };
}
