import type { ListeningProject } from '@/common/types/platform/listeningProject';

export type Speakers = Map<string, { name: string; tone: number }>;

/** Assign one consistent accent to a speaker across the script, timeline and preview. */
export function speakerMap(project: ListeningProject): Speakers {
  const names = new Map<string, number>();
  const speakers: Speakers = new Map();
  for (const section of project.sections)
    for (const segment of section.segments) {
      const name =
        segment.type === 'speech'
          ? segment.speaker?.trim() || segment.voice || project.defaults.voice
          : segment.type === 'clip'
            ? segment.analysis?.speaker.trim()
            : undefined;
      if (!name) continue;
      if (!names.has(name)) names.set(name, names.size % 6);
      speakers.set(segment.id, { name, tone: names.get(name)! });
    }
  return speakers;
}
