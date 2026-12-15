import { recognize, type Inference } from './client.js';

/** Cap concurrent inference across all users, including imports, QA and multi-region tasks. */
export function limitInference(infer: Inference, limit = 2): Inference {
  let active = 0;
  const waiting = new Set<() => void>();
  return async (file, prompt, signal, schema) => {
    signal.throwIfAborted();
    if (active >= limit)
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          signal.removeEventListener('abort', abort);
          waiting.delete(resume);
          resolve();
        };
        const abort = () => {
          waiting.delete(resume);
          reject(new Error('AUDIO_CANCELLED'));
        };
        waiting.add(resume);
        signal.addEventListener('abort', abort, { once: true });
      });
    else active++;
    try {
      signal.throwIfAborted();
      return await infer(file, prompt, signal, schema);
    } finally {
      const next = waiting.values().next().value;
      if (next) next();
      else active--;
    }
  };
}
export const transcribeChunk = limitInference(recognize);
