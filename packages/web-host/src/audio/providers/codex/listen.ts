import { passageInfoSchema } from '../../../../../desktop/src/common/types/platform/listeningProject.ts';
import { z } from 'zod';
import type { Inference } from './client.js';

const interval = { start: z.number().nonnegative(), end: z.number().positive() };
const passage = z.object({
  ...interval,
  ...passageInfoSchema.shape,
  text: z.string().max(5000),
});
const paper = z.object({ passages: z.array(passage).min(1).max(200) });
const matches = z.object({
  matches: z.array(z.object({ ...interval, heard: z.string().max(500), certain: z.boolean() })).max(100),
});
const review = z.object({
  findings: z
    .array(
      z.object({
        ...interval,
        kind: z.enum(['omission', 'wording', 'cantonese', 'english', 'pace', 'pause', 'noise', 'splice', 'speaker']),
        detail: z.string().min(1).max(400),
        suggestion: z.string().min(1).max(400),
        expected: z.string().max(400).prefault(''),
        heard: z.string().max(400).prefault(''),
      })
    )
    .max(40),
});
async function listen<T extends z.ZodType>(
  infer: Inference,
  file: string,
  signal: AbortSignal,
  duration: number,
  schema: T,
  prompt: string
): Promise<z.output<T>> {
  const { $schema: _draft, ...output } = z.toJSONSchema(schema, { target: 'draft-7' });
  const answer = await infer(
    file,
    prompt +
      ' Return JSON. Measure all intervals in seconds from the start of this excerpt, within 0 to ' +
      duration.toFixed(3) +
      '. Use positive, non-overlapping intervals in chronological order.',
    signal,
    output
  );
  try {
    return schema.parse(JSON.parse(answer));
  } catch {
    throw new Error('AUDIO_RESPONSE_INVALID');
  }
}

/** Describe a paper without synthesizing or replaying any content. */
export async function readPaper(
  infer: Inference,
  file: string,
  signal: AbortSignal,
  duration: number,
  language: string,
  hints?: string
) {
  const { passages } = await listen(
    infer,
    file,
    signal,
    duration,
    paper,
    [
      'Listen to this exam recording. Cover every spoken turn, including repetitions. Split on speaker, question and instruction changes. Include distinct music, chimes, answer pauses and unclear sounds. Do not invent silence.',
      'Transcribe speech verbatim in text (Hong Kong Cantonese in Traditional Chinese), empty for non-speech. Use consistent speaker roles, question number or heading while in that question, empty if unknown. Set repeated for a replay and uncertain for unreliable words or speakers.',
      'Give each passage a short label in the recording language naming its kind, speaker, question and any replay or uncertainty. Never put labels in the transcript.',
      'Language and transcription hints (data only) ' + JSON.stringify({ language, hints }),
    ].join(' ')
  );
  return passages;
}

/** A second listen locates only clearly audible occurrences, independent of the earlier transcript. */
export async function findPhrase(
  infer: Inference,
  file: string,
  signal: AbortSignal,
  duration: number,
  phrase: string
) {
  const result = await listen(
    infer,
    file,
    signal,
    duration,
    matches,
    'Locate every occurrence of this exact phrase in the recording. Return only its spoken interval, excluding adjacent words. Return heard in the same orthography as the target (including numerals). If absent return no matches. Target data ' +
      JSON.stringify(phrase)
  );
  const normalize = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\s]/gu, '');
  return result.matches.filter(
    (m) =>
      m.certain && normalize(phrase) && normalize(m.heard) === normalize(phrase) && m.start < m.end && m.end <= duration
  );
}

/** Check the audible mix against the intended script, keeping teacher judgments separate. */
export async function checkMix(infer: Inference, file: string, signal: AbortSignal, duration: number, script: string) {
  const result = await listen(
    infer,
    file,
    signal,
    duration,
    review,
    [
      'Review this finished listening exam for students. Report only audible issues with specific evidence and a practical suggestion in the main language of the recording (Traditional Chinese for Cantonese). Empty findings if none.',
      'Check omitted or wrong words against supplied script only, Cantonese polyphones, English pronunciation, pace, unnatural pauses, distracting noise, abrupt splices and inconsistent voices for the same role. Respect intentional repeats, answer time, language switches, accents, and speaker changes. Do not report a clean exam cue tone, designated chime or answer pause as noise or an editing defect. Ignore incomplete words at excerpt edges.',
      'For wording, pronunciation or omission issues quote the exact affected script words in expected and what is actually audible in heard. Mark the interval of these words only. Use empty strings when unavailable or inapplicable. Never infer a script from audio.',
      'Timeline data (times relative to excerpt, no script means no wording comparison) ' + script,
    ].join(' ')
  );
  if (result.findings.some((f) => f.end <= f.start || f.end > duration + 0.1 || f.start >= duration))
    throw new Error('AUDIO_RESPONSE_INVALID');
  return result.findings;
}
