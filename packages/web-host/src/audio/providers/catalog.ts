import { z } from 'zod';
import { DEFAULT_TRANSCRIPTION_MODEL, type AudioModel, type AudioModelCatalog } from '../types.js';
import { withCodex, requireLogin } from './codex/client.js';

const page = z.object({
  data: z.array(
    z.object({
      model: z.string(),
      displayName: z.string(),
      hidden: z.boolean().optional(),
      inputModalities: z.array(z.string()).optional(),
    })
  ),
  nextCursor: z.string().nullish(),
});

/** Discover the active ChatGPT account and its audio capability without starting a turn. */
export function discoverAstra(): Promise<AudioModelCatalog> {
  return withCodex(AbortSignal.timeout(20000), async ({ request }) => {
    await requireLogin(request);
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const result = page.safeParse(await request('model/list', { limit: 100, cursor }));
      if (!result.success) throw new Error('AUDIO_CATALOG_UNAVAILABLE');
      const model = result.data.data.find(
        (m) => !m.hidden && m.model === DEFAULT_TRANSCRIPTION_MODEL && m.inputModalities?.includes('audio')
      );
      if (model)
        return {
          models: [{ id: model.model, name: model.displayName, audioInput: true, parameters: [], reasoning: ['low'] }],
          fetchedAt: Date.now(),
        };
      cursor = result.data.nextCursor ?? undefined;
      if (cursor && (seen.has(cursor) || seen.size >= 100)) throw new Error('AUDIO_CATALOG_UNAVAILABLE');
      if (cursor) seen.add(cursor);
    } while (cursor);
    throw new Error('AUDIO_MODEL_UNSUPPORTED');
  });
}

export class AudioCatalog {
  private cache?: AudioModelCatalog;
  private pending?: Promise<AudioModelCatalog>;
  constructor(private readonly discover = discoverAstra) {}
  async get(refresh = false): Promise<AudioModelCatalog> {
    if (refresh) this.cache = undefined;
    if (!refresh && this.cache && Date.now() - this.cache.fetchedAt < 30000) return this.cache;
    if (!this.pending)
      this.pending = this.discover()
        .then((value) => {
          this.cache = value;
          return value;
        })
        .finally(() => {
          this.pending = undefined;
        });
    return this.pending;
  }
  async resolve(id: string): Promise<AudioModel> {
    if (id !== DEFAULT_TRANSCRIPTION_MODEL) throw new Error('AUDIO_MODEL_UNSUPPORTED');
    const model = (await this.get()).models.find((item) => item.id === id && item.audioInput);
    if (!model) throw new Error('AUDIO_MODEL_UNSUPPORTED');
    return model;
  }
}
