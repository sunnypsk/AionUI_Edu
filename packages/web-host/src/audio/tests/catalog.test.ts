import { describe, expect, it, vi } from 'vitest';
import { AudioCatalog, discoverAstra } from '../providers/catalog.js';
import { withCodex, codexFailure } from '../providers/codex/client.js';
import { limitInference } from '../providers/codex/queue.js';
import { DEFAULT_TRANSCRIPTION_MODEL as model } from '../types.js';

vi.mock('../providers/codex/client.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../providers/codex/client.js')>()),
  withCodex: vi.fn(),
}));

describe('managed Codex audio capability', () => {
  it.each([
    ['content_filter', 'AUDIO_CONTENT_FILTERED'],
    ['max_output_tokens', 'AUDIO_OUTPUT_TRUNCATED'],
    ['model_not_found', 'AUDIO_MODEL_UNSUPPORTED'],
    ['usage limit', 'AUDIO_RATE_LIMITED'],
    ['private provider diagnostics', 'AUDIO_CODEX_FAILED'],
  ])('sanitizes the Codex error %s', (message, code) => {
    expect(codexFailure({ message })).toBe(code);
  });
  const setup = (account: unknown, modalities: string[]) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ account })
      .mockResolvedValueOnce({ data: [], nextCursor: 'last' })
      .mockResolvedValueOnce({ data: [{ model, displayName: 'Astra', inputModalities: modalities }] });
    vi.mocked(withCodex).mockImplementationOnce((_signal, run) => run({ request, listen: vi.fn() }, ''));
    return request;
  };
  it('checks every model page with no inference and caches successful discovery', async () => {
    const request = setup({ type: 'chatgpt' }, ['text', 'audio']);
    const catalog = new AudioCatalog();
    expect((await catalog.resolve(model)).audioInput).toBe(true);
    await catalog.get();
    expect(request.mock.calls.map((c) => c[0])).toEqual(['account/read', 'model/list', 'model/list']);
    await expect(catalog.resolve('google/gemini-3.8-flash')).rejects.toThrow('AUDIO_MODEL_UNSUPPORTED');
  });
  it.each([null, { type: 'apiKey' }])('requires a ChatGPT login (%s)', async (account) => {
    setup(account, ['audio']);
    await expect(discoverAstra()).rejects.toThrow('AUDIO_CODEX_LOGIN_REQUIRED');
  });
  it('does not infer audio support from a model name', async () => {
    setup({ type: 'chatgpt' }, ['text']);
    await expect(discoverAstra()).rejects.toThrow('AUDIO_MODEL_UNSUPPORTED');
  });
  it('cancels queued recordings without starting another process', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const infer = vi.fn(async () => {
      await held;
      return 'ok';
    });
    const run = limitInference(infer, 1);
    const stop = new AbortController();
    const first = run('a', '', new AbortController().signal);
    const next = run('b', '', stop.signal);
    stop.abort();
    await expect(next).rejects.toThrow('AUDIO_CANCELLED');
    release();
    await first;
    expect(infer).toHaveBeenCalledTimes(1);
  });
});
