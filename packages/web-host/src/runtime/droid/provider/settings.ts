import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { idSchema, MODELS } from '../types.js';
import {
  isModelSelectionAvailable,
  type CliModel,
} from '../../../../../desktop/src/common/types/platform/cliModels.js';
import type { DroidUsage, SpecialistSettings } from '../../../../../desktop/src/common/types/platform/specialists.js';

// Migration defaults only. Selectable capabilities always come from the CLI catalog.
export const LEGACY_EFFORTS = { argon: 'low', opus: 'medium' } as const;
export const defaultSettings = (): SpecialistSettings => ({
  argon: { model: MODELS.argon, reasoningEffort: LEGACY_EFFORTS.argon },
  opus: { model: MODELS.opus, reasoningEffort: LEGACY_EFFORTS.opus },
});
const selection = z
  .object({ model: z.string().trim().min(1).max(512), reasoningEffort: z.string().trim().min(1).max(128).nullable() })
  .strict();
export const settingsSchema = z.object({ argon: selection, opus: selection }).strict();
const usageSchema = z.object({ droidEnabled: z.boolean() }).strict();

/** Owner-scoped preferences are separate from Factory's CLI configuration and credentials. */
export class SpecialistSettingsStore {
  private pending = new Map<string, Promise<unknown>>();
  constructor(private readonly dataDir: string) {}

  // Serialize reads with writes so an older admission check cannot complete after opt-out.
  private async ordered<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const pending = (this.pending.get(userId) ?? Promise.resolve()).catch(() => {}).then(operation);
    this.pending.set(userId, pending);
    try {
      return await pending;
    } finally {
      if (this.pending.get(userId) === pending) this.pending.delete(userId);
    }
  }
  private file(userId: string, name: string): string {
    return path.join(this.dataDir, 'droid', 'users', idSchema.parse(userId), name);
  }
  private read<T>(userId: string, name: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
    return this.ordered(userId, async () => {
      try {
        return schema.parse(JSON.parse(await readFile(this.file(userId, name), 'utf8')));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
        throw new Error('SPECIALIST_SETTINGS_INVALID', { cause: error });
      }
    });
  }
  private write<T extends SpecialistSettings | DroidUsage>(userId: string, name: string, value: T): Promise<T> {
    return this.ordered(userId, async () => {
      const target = this.file(userId, name);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      const temporary = `${target}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
      await rename(temporary, target);
      return value;
    });
  }
  /** Opt-in is independent of the CLI, credentials and existing model selections. */
  usage(userId: string): Promise<DroidUsage> {
    return this.read(userId, 'usage.json', usageSchema, { droidEnabled: false });
  }
  async saveUsage(userId: string, input: unknown): Promise<DroidUsage> {
    return this.write(userId, 'usage.json', usageSchema.parse(input));
  }
  get(userId: string): Promise<SpecialistSettings> {
    return this.read(userId, 'preferences.json', settingsSchema, defaultSettings());
  }
  async save(userId: string, input: unknown, models: CliModel[]): Promise<SpecialistSettings> {
    const value = settingsSchema.parse(input) as SpecialistSettings;
    if (!Object.values(value).every((item) => isModelSelectionAvailable(item, models)))
      throw new Error('SPECIALIST_MODEL_UNAVAILABLE');
    return this.write(userId, 'preferences.json', value);
  }
}
