import path from 'node:path';
import { LISTENING_LIMITS } from '../../../../../desktop/src/common/types/platform/listeningProject.ts';
import type { AudioFinding } from '../../../../../desktop/src/common/types/platform/audioTools.ts';
import type {
  ListeningProject,
  ListeningTimelineEntry,
} from '../../../../../desktop/src/common/types/platform/listeningProject.ts';
import type { Inference } from '../../providers/codex/client.js';
import type { MediaServices } from '../../providers/media.js';
import { checkMix, findPhrase } from '../../providers/codex/listen.js';

export type Listener = { infer: Inference; cut: MediaServices['chunk'] };
type Excerpt = { file: string; directory: string; signal: AbortSignal; listener: Listener };
const round = (n: number) => Number(n.toFixed(3));

/** Re-listen to the selected original clip, returning source seconds usable by the manual range marker. */
export async function locatePhrase(
  { file, directory, listener, signal }: Excerpt,
  start: number,
  end: number,
  phrase: string
) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    end - start > LISTENING_LIMITS.TRACK_SECONDS ||
    start > Number.MAX_SAFE_INTEGER
  )
    throw new Error('AUDIO_REPLACEMENT_INVALID');
  const hits: { start: number; end: number }[] = [];
  for (let offset = start; offset < end; offset += 230) {
    signal.throwIfAborted();
    const length = Math.min(end - offset, 240);
    const part = path.join(directory, 'find-' + offset + '.mp3');
    await listener.cut(file, part, offset, length, signal);
    const matches = await findPhrase(listener.infer, part, signal, length, phrase);
    for (const m of matches) {
      const from = Math.max(start, round(offset + m.start)),
        to = Math.min(end, round(offset + m.end));
      if (from < to && !hits.some((h) => h.start < to && h.end > from)) hits.push({ start: from, end: to });
    }
    if (offset + length >= end) break;
  }
  return hits;
}

/** Review the assembled file, including joins. Overlap gives each window context on both sides. */
export async function reviewMix(
  { file, directory, listener, signal }: Excerpt,
  project: ListeningProject,
  entries: ListeningTimelineEntry[],
  duration: number
) {
  const segments = new Map(
    project.sections.flatMap((s) => s.segments.map((segment) => [segment.id, segment] as const))
  );
  const findings: AudioFinding[] = [];
  let incomplete = false;
  for (let offset = 0; offset < duration; offset += 230) {
    signal.throwIfAborted();
    const start = Math.max(0, offset - 4),
      end = Math.min(duration, offset + 234);
    const part = path.join(directory, 'mix-' + offset + '.mp3');
    const local = entries.filter((e) => e.start < end && e.end > start);
    const script = local.map((e) => {
      const seg = e.segmentId ? segments.get(e.segmentId) : undefined;
      return {
        start: round(e.start - start),
        end: round(e.end - start),
        type: e.type,
        play: e.play,
        ...(seg?.type === 'clip' && seg.analysis
          ? { kind: seg.analysis.kind, speaker: seg.analysis.speaker, repeated: seg.analysis.repeated }
          : {}),
        ...(seg?.type === 'speech'
          ? { speaker: seg.speaker, voice: seg.voice ?? project.defaults.voice, text: seg.text }
          : seg?.type === 'clip' && seg.transcript?.verified
            ? { text: seg.transcript.text }
            : {}),
      };
    });
    try {
      await listener.cut(file, part, start, end - start, signal);
      let timeline = JSON.stringify(script);
      if (timeline.length > 32000) {
        incomplete = true;
        timeline = JSON.stringify(script.map((entry) => ({ ...entry, text: undefined })));
        if (timeline.length > 32000) timeline = '[]';
      }
      const result = await checkMix(listener.infer, part, signal, end - start, timeline);
      for (const f of result) {
        const from = round(start + f.start),
          to = Math.min(end, round(start + f.end));
        if (from < offset || from >= offset + 230 || from >= to) continue;
        const entry = local.find((e) => e.start <= from && e.end > from);
        const { expected, heard, ...details } = f;
        const finding: AudioFinding = { ...details, start: from, end: to, segmentId: entry?.segmentId };
        const segment = entry?.segmentId ? segments.get(entry.segmentId) : undefined;
        // Resolve against this actual play, including preceding gaps and measured speech durations.
        if (entry && to <= entry.end && segment) {
          const original =
            segment.type === 'speech'
              ? segment.text
              : segment.type === 'clip' && segment.transcript?.verified
                ? segment.transcript.text
                : undefined;
          if (expected.trim() && original?.includes(expected) && (heard.trim() || f.kind === 'omission')) {
            finding.expected = expected;
            finding.heard = heard;
          }
          if (segment.type === 'clip') {
            const start = round(segment.start + from - entry.start);
            const end = Math.min(segment.end, round(segment.start + to - entry.start));
            if (start >= segment.start && start < end) finding.sourceRange = { start, end };
          }
        }
        findings.push(finding);
      }
    } catch {
      signal.throwIfAborted();
      incomplete = true;
    }
  }
  return { findings, incomplete };
}
