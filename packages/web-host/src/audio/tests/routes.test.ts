import http from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioRuntime } from '../routes.js';
import { agentTask } from '../types.js';
import { signBrowserCapability } from '../../runtime/browser/types.js';
import { AudioStore } from '../store.js';
import { AudioManager } from '../manager.js';
import { wav } from '../track/tests/wav.js';

describe('audio settings authentication and CSRF', () => {
  let directory: string;
  let runtime: Awaited<ReturnType<typeof createAudioRuntime>>;
  let backend: http.Server;
  let host: http.Server;
  let url: string;
  let customOverride: boolean;
  beforeEach(async () => {
    vi.stubEnv('AIONUI_MANAGED_CODEX_LAUNCHER', undefined);
    directory = await mkdtemp(path.join(os.tmpdir(), 'audio-routes-'));
    customOverride = false;
    await mkdir(path.join(directory, 'workspace'));
    backend = http.createServer((req, res) => {
      const valid =
        req.headers.cookie?.startsWith('session=alice') ||
        req.headers.authorization === 'Bearer alice' ||
        (req.headers['x-aionui-runtime-token'] === 'fixture-runtime-token' &&
          req.headers['x-aionui-user-id'] === 'alice');
      res.setHeader('content-type', 'application/json');
      if (!valid) {
        res.writeHead(401).end('{}');
        return;
      }
      res.end(
        JSON.stringify({
          data:
            req.url === '/api/auth/user'
              ? { user: { id: 'alice' } }
              : req.url === '/api/agents/management'
                ? [{ id: 'fixture', has_command_override: customOverride }]
                : req.url === '/api/fs/upload/limits'
                  ? { maxBytes: 256 * 1024 * 1024 }
                  : req.url === '/api/system/current-user'
                    ? { id: 'alice' }
                    : {
                        id: 'lesson',
                        extra: { workspace: path.join(directory, 'workspace'), backend: 'codex', agent_id: 'fixture' },
                      },
        })
      );
    });
    await new Promise<void>((resolve) => backend.listen(0, '127.0.0.1', resolve));
    runtime = await createAudioRuntime({ dataDir: directory });
    runtime.setBackendPort((backend.address() as { port: number }).port);
    host = http.createServer((req, res) => {
      void runtime.handleRequest(req, res).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(host.address() as { port: number }).port}`;
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await runtime.close();
    await Promise.all(
      [host, backend].map(
        (server) =>
          new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
          })
      )
    );
    await rm(directory, { recursive: true, force: true });
  });
  const save = (url: string, csrf: string, cookieCsrf = 'rotated') =>
    fetch(`${url}/api/edu/audio/settings`, {
      method: 'POST',
      headers: {
        cookie: `session=alice; aionui-csrf-token=${cookieCsrf}`,
        'x-csrf-token': csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: 'google/gemini-3.8-flash', apiKey: 'fixture-private-key' }),
    });
  it('requires login and the current CSRF token, then returns no secret key', async () => {
    expect((await fetch(`${url}/api/edu/audio/settings`)).status).toBe(401);
    expect((await save(url, 'stale')).status).toBe(403);
    const response = await save(url, 'rotated');
    expect(response.status).toBe(400);
    const loaded = await fetch(`${url}/api/edu/audio/settings`, { headers: { authorization: 'Bearer alice' } });
    expect(await loaded.text()).not.toContain('fixture-private-key');
  });
  it('allows explicitly clearing legacy credentials without reactivating the old model', async () => {
    await new AudioStore(directory).saveSettings('alice', {
      model: 'google/gemini-3.8-flash',
      apiKey: 'fixture-private-key',
    });
    const loaded = await fetch(url + '/api/edu/audio/settings', { headers: { authorization: 'Bearer alice' } });
    expect(await loaded.json()).toEqual({ data: { model: 'gpt-6.3-astra', hasApiKey: true } });
    const response = await fetch(url + '/api/edu/audio/settings', {
      method: 'POST',
      headers: { authorization: 'Bearer alice', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'google/gemini-3.8-flash', clearApiKey: true }),
    });
    expect(await response.json()).toMatchObject({ data: { hasApiKey: false } });
  });
  it('reports authoritative upload limits and separate readiness without exposing the saved key', async () => {
    const request = () =>
      fetch(`${url}/api/edu/audio/capabilities?conversation_id=lesson`, { headers: { authorization: 'Bearer alice' } });
    const first = await (await request()).json();
    expect(first).toMatchObject({
      data: {
        uploadMaxBytes: 268435456,
        transcription: { available: false, codex: { available: false }, reason: 'AUDIO_UNAVAILABLE' },
        tts: { available: expect.any(Boolean) },
        render: { available: expect.any(Boolean) },
      },
    });
    await new AudioStore(directory).saveSettings('alice', {
      model: 'google/gemini-3.8-flash',
      apiKey: 'fixture-private-key',
    });
    const second = await (await request()).text();
    expect(JSON.parse(second)).toMatchObject({
      data: { transcription: { available: false, codex: { available: false } } },
    });
    expect(second).not.toContain('fixture-private-key');
  });
  it('enforces CSRF and revision guards on replacement and bundle endpoints', async () => {
    await writeFile(
      path.join(directory, 'workspace', 'original.listening.json'),
      JSON.stringify({
        version: 1,
        title: 'source',
        sections: [{ id: 'a', segments: [{ id: 'clip', type: 'clip', path: 'source.mp3', start: 0, end: 10 }] }],
      })
    );
    const target = { conversation_id: 'lesson', path: 'original.listening.json', revision: 'outdated' };
    const post = (route: string, csrf: string, input: object) =>
      fetch(`${url}/api/edu/audio/listening/${route}`, {
        method: 'POST',
        headers: {
          cookie: 'session=alice; aionui-csrf-token=token',
          'content-type': 'application/json',
          'x-csrf-token': csrf,
        },
        body: JSON.stringify(input),
      });
    const locate = { ...target, clipId: 'clip', phrase: '2025' };
    expect((await post('replacements/locate', 'wrong', locate)).status).toBe(403);
    expect(await (await post('replacements/locate', 'token', locate)).json()).toEqual({
      error: { code: 'AUDIO_PROJECT_CONFLICT' },
    });
    expect((await post('qa/decision', 'wrong', { ...target, index: 0, decision: 'confirmed' })).status).toBe(403);
    const preview = { ...target, clipId: 'clip', start: 1, end: 2, text: '二零二六年', voice: 'HiuMaan' };
    expect((await post('replacements/preview', 'wrong', preview)).status).toBe(403);
    expect(await (await post('replacements/preview', 'token', preview)).json()).toEqual({
      error: { code: 'AUDIO_PROJECT_CONFLICT' },
    });
    expect(await (await post('bundle', 'token', target)).json()).toEqual({ error: { code: 'AUDIO_PROJECT_CONFLICT' } });
    expect(
      (await post('replacements/apply', 'wrong', { ...target, previewId: '00000000-0000-4000-8000-000000000000' }))
        .status
    ).toBe(403);
    const generate = { ...target, segment_ids: ['clip'] };
    expect((await post('segments/generate', 'wrong', generate)).status).toBe(403);
    expect(await (await post('segments/generate', 'token', generate)).json()).toEqual({
      error: { code: 'AUDIO_PROJECT_CONFLICT' },
    });
    const current = await (
      await fetch(
        `${url}/api/edu/audio/listening?${new URLSearchParams({ conversation_id: 'lesson', path: target.path })}`,
        {
          headers: { cookie: 'session=alice' },
        }
      )
    ).json();
    expect(
      await (await post('segments/generate', 'token', { ...generate, revision: current.data.revision })).json()
    ).toEqual({
      error: { code: 'AUDIO_PROJECT_INVALID', details: ['segment_ids: clip is not a speech line'] },
    });
    expect((await post('segments/generate', 'token', { ...generate, segment_ids: [] })).status).toBe(400);
  });
  it('keeps analysis jump targets valid after replacing or removing the original clip', async () => {
    const projectPath = 'edited.listening.json';
    const project = {
      version: 1,
      title: 'edited',
      sourceAudio: 'source.mp3',
      sections: [
        {
          id: 'a',
          segments: [
            {
              id: 'replacement',
              type: 'speech',
              text: '二零二六年',
              replaces: { path: 'source.mp3', start: 0, end: 2 },
            },
            { id: 'remaining', type: 'clip', path: 'source.mp3', start: 2, end: 6 },
          ],
        },
      ],
    };
    const file = path.join(directory, 'workspace', projectPath);
    await writeFile(file, JSON.stringify(project));
    await writeFile(path.join(directory, 'workspace', 'source.mp3'), 'fixture');
    await runtime.close();
    await new AudioStore(directory).saveTask({
      id: '00000000-0000-4000-8000-000000000001',
      owner: { userId: 'alice', conversationId: 'lesson', workspace: path.join(directory, 'workspace') },
      epoch: 0,
      kind: 'analysis',
      status: 'completed',
      createdAt: 1,
      updatedAt: 1,
      projectPath,
      files: [{ path: 'source.mp3', format: 'mp3' }],
      completedChunks: 1,
      totalChunks: 1,
      warnings: [],
      usage: [],
      issues: [{ code: 'AUDIO_CONTENT_FILTERED', startSecond: 0, endSecond: 2, segmentId: 'removed' }],
    });
    runtime = await createAudioRuntime({ dataDir: directory });
    runtime.setBackendPort((backend.address() as { port: number }).port);
    const load = async () =>
      (
        await (
          await fetch(
            `${url}/api/edu/audio/listening?${new URLSearchParams({
              conversation_id: 'lesson',
              path: projectPath,
            })}`,
            { headers: { authorization: 'Bearer alice' } }
          )
        ).json()
      ).data;
    expect((await load()).tasks[0].issues[0].segmentId).toBe('replacement');
    project.sections[0].segments.shift();
    await writeFile(file, JSON.stringify(project));
    expect((await load()).tasks[0].issues[0].segmentId).toBeUndefined();
  });
  it('reports a custom CLI as audio-capable only after its signed launcher actually connects', async () => {
    customOverride = true;
    const capabilities = async () =>
      (
        await (
          await fetch(`${url}/api/edu/audio/capabilities?conversation_id=lesson`, {
            headers: { authorization: 'Bearer alice' },
          })
        ).json()
      ).data;
    expect((await capabilities()).tools).toMatchObject({ available: false });
    const capability = signBrowserCapability(runtime.env.AIONUI_AUDIO_SIGNING_KEY, 'alice', 'lesson');
    const response = await fetch(`${runtime.env.AIONUI_AUDIO_GATEWAY}/lifecycle`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aionui-audio-capability': capability,
        'x-aionui-runtime-token': 'fixture-runtime-token',
      },
      body: JSON.stringify({ event: 'start', event_id: 'custom', thread_id: 'thread' }),
    });
    expect(response.status).toBe(200);
    expect((await capabilities()).tools).toEqual({ available: true });
  });
  it('rejects unsigned, stopped, excessive and out-of-workspace media reads before decoding', async () => {
    const cap = signBrowserCapability(runtime.env.AIONUI_AUDIO_SIGNING_KEY, 'alice', 'lesson');
    const request = async (route: string, input: unknown, token = cap) => {
      const res = await fetch(runtime.env.AIONUI_AUDIO_GATEWAY + route, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-aionui-audio-capability': token,
          'x-aionui-runtime-token': 'fixture-runtime-token',
        },
        body: JSON.stringify(input),
      });
      return res.json();
    };
    const input = { name: 'listen_audio', arguments: { path: '../private.mp3' } };
    expect(await request('/media', input, 'invalid')).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    expect(await request('/media', input)).toMatchObject({ error: { code: 'AUDIO_PARENT_STOPPED' } });
    await request('/lifecycle', { event: 'start', thread_id: 't', event_id: 'e' });
    expect(await request('/media', input)).toMatchObject({ error: { code: 'AUDIO_FILE_FORBIDDEN' } });
    expect(await request('/media', { name: 'inspect_video', arguments: { path: 'a.mp4', frames: 9 } })).toMatchObject({
      error: { code: 'INVALID_REQUEST' },
    });
  });
  it('requires both a valid conversation capability and Core runtime identity', async () => {
    const capability = signBrowserCapability(runtime.env.AIONUI_AUDIO_SIGNING_KEY, 'alice', 'lesson');
    const request = (cap: string, token: string) =>
      fetch(`${runtime.env.AIONUI_AUDIO_GATEWAY}/command`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-aionui-audio-capability': cap,
          'x-aionui-runtime-token': token,
        },
        body: JSON.stringify({
          name: 'synthesize_speech',
          arguments: { action: 'status', task_id: '00000000-0000-4000-8000-000000000000' },
        }),
      });
    expect((await request('invalid', 'fixture-runtime-token')).status).toBe(401);
    expect((await request(capability, 'wrong')).status).toBe(401);
    expect(await (await request(capability, 'fixture-runtime-token')).json()).toMatchObject({
      error: { code: 'AUDIO_TASK_NOT_FOUND' },
    });
  });
  it('serves waveform peaks and short source ranges only to the conversation owner', async () => {
    await runtime.close();
    const decode = async (
      _source: string,
      destination: string,
      _signal: AbortSignal,
      window?: { start: number; end: number }
    ) => writeFile(destination, wav(Array.from({ length: window ? 2400 : 24000 }, () => 100)));
    runtime = await createAudioRuntime({
      dataDir: directory,
      manager: new AudioManager(directory, {
        trackMedia: {
          probe: async () => 30,
          silence: async () => {},
          tone: async () => {},
          decode,
          assemble: async () => {},
        },
      }),
    });
    runtime.setBackendPort((backend.address() as { port: number }).port);
    await mkdir(path.join(directory, 'workspace', 'listening'));
    await writeFile(path.join(directory, 'workspace', 'listening', 'unit.listening.json'), '{}');
    await writeFile(path.join(directory, 'workspace', 'source.mp3'), 'mp3');
    const get = (route: string, query: Record<string, string>, cookie = 'session=alice') =>
      fetch(
        `${url}/api/edu/audio/listening/${route}?${new URLSearchParams({
          conversation_id: 'lesson',
          path: 'listening/unit.listening.json',
          source: 'source.mp3',
          ...query,
        })}`,
        { headers: { cookie } }
      );
    const peaks = await get('peaks', {});
    expect(peaks.status).toBe(200);
    expect(peaks.headers.get('content-type')).toBe('application/octet-stream');
    expect(Buffer.from(await peaks.arrayBuffer()).toString('latin1', 0, 4)).toBe('LPK1');
    const range = await get('range', { start: '1', end: '1.1' });
    expect(range.headers.get('content-type')).toBe('audio/wav');
    expect(Buffer.from(await range.arrayBuffer()).toString('latin1', 0, 4)).toBe('RIFF');
    expect(await (await get('range', { start: '0', end: '31' })).json()).toEqual({
      error: { code: 'AUDIO_RANGE_INVALID' },
    });
    expect((await get('peaks', { path: 'notes.json' })).status).toBe(403);
    expect((await get('peaks', {}, 'session=mallory')).status).toBe(401);
  });
  it('serves the listening editor with CSRF-protected saves and revision checks', async () => {
    await mkdir(path.join(directory, 'workspace', 'listening'));
    const project = { version: 1, title: '單元二', sections: [{ id: 'a', segments: [{ id: 'p', type: 'chime' }] }] };
    await writeFile(path.join(directory, 'workspace', 'listening', 'unit.listening.json'), JSON.stringify(project));
    const target = { conversation_id: 'lesson', path: 'listening/unit.listening.json' };
    const loaded = await fetch(`${url}/api/edu/audio/listening?${new URLSearchParams(target)}`, {
      headers: { cookie: 'session=alice' },
    });
    const state = ((await loaded.json()) as { data: { revision: string; project: { title: string }; tasks: [] } }).data;
    expect(state).toMatchObject({ project: { title: '單元二' }, tasks: [] });
    const put = (csrf: string, revision: string) =>
      fetch(`${url}/api/edu/audio/listening`, {
        method: 'PUT',
        headers: {
          cookie: 'session=alice; aionui-csrf-token=token',
          'x-csrf-token': csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ...target, revision, project: { ...project, title: '單元三' } }),
      });
    expect((await put('stale', state.revision)).status).toBe(403);
    const saved = await put('token', state.revision);
    expect(await saved.json()).toMatchObject({ data: { project: { title: '單元三' } } });
    expect(await (await put('token', state.revision)).json()).toEqual({ error: { code: 'AUDIO_PROJECT_CONFLICT' } });
    expect(
      (
        await fetch(
          `${url}/api/edu/audio/listening?${new URLSearchParams({ ...target, path: '../x.listening.json' })}`,
          {
            headers: { cookie: 'session=alice' },
          }
        )
      ).status
    ).toBe(403);
  });
  it('returns listening project validation details to the agent', async () => {
    await writeFile(path.join(directory, 'workspace', 'unit.listening.json'), JSON.stringify({ version: 1 }));
    const response = await fetch(`${runtime.env.AIONUI_AUDIO_GATEWAY}/command`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aionui-audio-capability': signBrowserCapability(runtime.env.AIONUI_AUDIO_SIGNING_KEY, 'alice', 'lesson'),
        'x-aionui-runtime-token': 'fixture-runtime-token',
      },
      body: JSON.stringify({ name: 'render_listening_track', arguments: { project_path: 'unit.listening.json' } }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: 'AUDIO_PROJECT_INVALID',
        details: expect.arrayContaining([expect.stringMatching(/^title: /), expect.stringMatching(/^sections: /)]),
      },
    });
  });
});

describe('agent task view', () => {
  it('omits usage, cost and cost warnings from tool results', () => {
    const view = agentTask({
      id: 'task',
      kind: 'transcription',
      status: 'completed',
      createdAt: 1,
      updatedAt: 2,
      completedChunks: 1,
      totalChunks: 1,
      files: [{ path: 'audio/task/transcript.srt', format: 'srt' }],
      usage: [{ chunk: 1, costUsd: 0.002 }],
      costUsd: 0.002,
      warnings: ['AUDIO_COST_INCOMPLETE', 'AUDIO_APPROXIMATE_TIMESTAMPS'],
    });
    expect(view).not.toHaveProperty('usage');
    expect(view).not.toHaveProperty('costUsd');
    expect(view.warnings).toEqual(['AUDIO_APPROXIMATE_TIMESTAMPS']);
    expect(view.files).toEqual([{ path: 'audio/task/transcript.srt', format: 'srt' }]);
  });
});
