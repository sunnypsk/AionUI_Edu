import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryProvider } from '../../droid/provider/sdk.js';
import { createSpecialistRuntime } from '../../droid/routes.js';
import { SpecialistManager } from '../../droid/manager.js';
import { signBrowserCapability } from '../../browser/types.js';
import { specialistCodexLaunch } from '../../droid/launcher.js';
import { browserCodexLaunch, browserCodexSpawn } from '../../browser/launcher.js';
import { startStaticServer, type StaticServerHandle } from '../../../static-server.js';

describe('specialist gateway ownership and parent Stop', () => {
  let directory: string;
  let core: http.Server;
  let runtime: Awaited<ReturnType<typeof createSpecialistRuntime>>;
  let host: StaticServerHandle;
  let capability: string;
  let manager: SpecialistManager;
  let provider: FactoryProvider;
  let requests: string[];
  let identity: string;
  beforeEach(async () => {
    requests = [];
    identity = 'teacher';
    directory = await mkdtemp(path.join(os.tmpdir(), 'aion-gateway-'));
    core = http.createServer((req, res) => {
      requests.push(req.url ?? '');
      const authenticated =
        req.headers.cookie === 'fixture=teacher' || req.headers['x-aionui-runtime-token'] === 'fixture-runtime';
      res.setHeader('content-type', 'application/json');
      if (!authenticated) {
        res.writeHead(401).end('{}');
        return;
      }
      if (req.url === '/api/auth/user' && req.headers.cookie === 'fixture=teacher')
        res.end(JSON.stringify({ data: { user: { id: 'teacher' } } }));
      else if (req.url === '/api/system/current-user') res.end(JSON.stringify({ data: { id: identity } }));
      else if (req.url === '/api/conversations/lesson')
        res.end(JSON.stringify({ data: { id: 'lesson', extra: { workspace: directory } } }));
      else if (req.url === '/api/conversations/lesson/cancel') res.end(JSON.stringify({ data: { idle: true } }));
      else res.writeHead(404).end('{}');
    });
    await new Promise<void>((resolve) => core.listen(0, '127.0.0.1', resolve));
    manager = new SpecialistManager(directory, {
      open: async () => {
        throw new Error('SPECIALIST_AUTH_REQUIRED');
      },
    });
    provider = new FactoryProvider(directory);
    runtime = await createSpecialistRuntime({ dataDir: directory, manager, provider });
    runtime.setBackendPort((core.address() as { port: number }).port);
    capability = signBrowserCapability(runtime.env.AIONUI_SPECIALISTS_SIGNING_KEY, 'teacher', 'lesson');
    host = await startStaticServer({
      staticDir: directory,
      backendPort: (core.address() as { port: number }).port,
      port: 0,
      handleRequest: runtime.handleRequest,
      onBackendResponse: runtime.onBackendResponse,
    });
  });
  afterEach(async () => {
    await runtime.close();
    await host.stop();
    core.closeAllConnections();
    await new Promise<void>((resolve) => core.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  const privateCall = (route: string, data: unknown, cap = capability, token = 'fixture-runtime') =>
    fetch(`${runtime.env.AIONUI_SPECIALISTS_GATEWAY}/${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-aionui-specialist-capability': cap,
        'x-aionui-runtime-token': token,
      },
      body: JSON.stringify(data),
    });
  const factory = (route: string, input?: unknown) =>
    fetch(`${host.url}/api/edu/factory/${route}`, {
      method: input === undefined ? 'GET' : 'POST',
      headers: { cookie: 'fixture=teacher', 'content-type': 'application/json' },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
  it('keeps the switch independent from probes and rejects stale Factory controls while disabled', async () => {
    const version = vi.spyOn(provider, 'version').mockResolvedValue('0.245.1');
    const models = vi.spyOn(provider, 'models').mockRejectedValue(new Error('no CLI'));
    expect(await (await factory('usage')).json()).toEqual({ data: { droidEnabled: false } });
    const controls = [
      ...['account', 'models', 'version'].map((route) => factory(route)),
      ...['login', 'check-update', 'install-update', 'settings'].map((route) => factory(route, {})),
    ];
    const denied = await Promise.all(controls.map(async (request) => (await request).json()));
    expect(denied).toEqual(Array(controls.length).fill({ error: { code: 'SPECIALIST_DISABLED' } }));
    expect(await (await factory('usage', { droidEnabled: true })).json()).toEqual({ data: { droidEnabled: true } });
    expect(version).not.toHaveBeenCalled();
    expect(models).not.toHaveBeenCalled();
    expect((await factory('version')).status).toBe(200);
    expect(version).toHaveBeenCalledOnce();
  });
  it('requires session ownership and a strict boolean when changing opt-in', async () => {
    expect((await fetch(`${host.url}/api/edu/factory/usage`)).status).toBe(401);
    expect((await factory('usage', { userId: 'other', droidEnabled: true })).status).toBe(400);
    expect((await factory('usage', { droidEnabled: 'false' })).status).toBe(400);
    expect(await manager.preferences.usage('teacher')).toEqual({ droidEnabled: false });
  });
  it('blocks stale start and reply calls without breaking the lifecycle or draft list', async () => {
    await factory('usage', { droidEnabled: true });
    await privateCall('lifecycle', { event: 'start', event_id: 'first', thread_id: 'parent' });
    await factory('usage', { droidEnabled: false });
    const start = { name: 'specialist_start', arguments: { specialist: 'argon', prompt: '範文' } };
    const reply = { name: 'specialist_reply', arguments: { task_id: crypto.randomUUID(), prompt: '修改' } };
    const denied = await Promise.all([start, reply].map(async (input) => (await privateCall('command', input)).json()));
    expect(denied).toEqual(Array(2).fill({ error: { code: 'SPECIALIST_DISABLED' } }));
    const read = await privateCall('command', { name: 'specialist_get', arguments: {} });
    expect(await read.json()).toEqual({ data: [] });
    await factory('usage', { droidEnabled: true });
    expect((await privateCall('command', start)).status).toBe(200);
  });
  it('rejects invalid capability and runtime token independently', async () => {
    expect((await privateCall('command', { name: 'specialist_get', arguments: {} }, 'wrong')).status).toBe(401);
    expect((await privateCall('command', { name: 'specialist_get', arguments: {} }, capability, 'wrong')).status).toBe(
      401
    );
  });
  it('requires a real browser session even when local Core identity is available', async () => {
    const response = await fetch(`${host.url}/api/edu/specialists/tasks?conversation_id=lesson`);
    expect(response.status).toBe(401);
  });
  it('checks live identity and ownership once per public task read', async () => {
    const response = await fetch(`${host.url}/api/edu/specialists/tasks?conversation_id=lesson`, {
      headers: { cookie: 'fixture=teacher' },
    });
    expect(response.status).toBe(200);
    expect(requests.filter((route) => route === '/api/system/current-user')).toHaveLength(1);
    expect(requests.filter((route) => route === '/api/conversations/lesson')).toHaveLength(1);
  });
  it('rejects an identity change even when the public session lookup is cached', async () => {
    const read = () =>
      fetch(`${host.url}/api/edu/specialists/tasks?conversation_id=lesson`, {
        headers: { cookie: 'fixture=teacher' },
      });
    expect((await read()).status).toBe(200);
    identity = 'other-teacher';
    expect((await read()).status).toBe(401);
    expect(requests.filter((route) => route === '/api/conversations/lesson')).toHaveLength(1);
  });
  it('refuses cross-origin cancellation even with a valid session cookie', async () => {
    const response = await fetch(`${host.url}/api/edu/specialists/cancel?conversation_id=lesson`, {
      method: 'POST',
      headers: { cookie: 'fixture=teacher', origin: 'https://foreign.invalid', 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(403);
  });
  it('interprets an owned idle-parent cancel response as Stop intent', async () => {
    await manager.preferences.saveUsage('teacher', { droidEnabled: true });
    await privateCall('lifecycle', { event: 'start', event_id: 'first', thread_id: 'parent' });
    const response = await fetch(`${host.url}/api/conversations/lesson/cancel`, {
      method: 'POST',
      headers: { cookie: 'fixture=teacher', 'content-type': 'application/json' },
      body: '{"turn_id":"stale"}',
    });
    expect(response.status).toBe(200);
    const start = await privateCall('command', {
      name: 'specialist_start',
      arguments: { specialist: 'argon', prompt: 'late' },
    });
    expect(await start.json()).toEqual({ error: { code: 'SPECIALIST_PARENT_STOPPED' } });
  });
  it('an unowned Stop does not change the admission state', async () => {
    await manager.preferences.saveUsage('teacher', { droidEnabled: true });
    await privateCall('lifecycle', { event: 'start', event_id: 'first', thread_id: 'parent' });
    await fetch(`${host.url}/api/conversations/lesson/cancel`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const start = await privateCall('command', {
      name: 'specialist_start',
      arguments: { specialist: 'argon', prompt: 'allowed' },
    });
    expect(start.status).toBe(200);
  });
});

describe('scoped specialist launcher', () => {
  const env = {
    AIONUI_SPECIALISTS_SIGNING_KEY: 'specialist-key',
    AIONUI_SPECIALISTS_ENABLED: '1',
    AIONUI_SPECIALISTS_GATEWAY: 'http://127.0.0.1:1',
    AIONUI_BROWSER_SIGNING_KEY: 'browser-key',
    AIONUI_BROWSER_GATEWAY: 'http://127.0.0.1:2',
    AIONUI_USER_ID: 'teacher',
    AIONUI_CONVERSATION_ID: 'lesson',
    AIONUI_RUNTIME_TOKEN: 'runtime',
  };
  it.each([undefined, '0', 'true'])('omits the MCP and capability when opt-in is %s', (enabled) => {
    const launch = specialistCodexLaunch(['app-server'], {
      ...env,
      AIONUI_SPECIALISTS_ENABLED: enabled,
      AIONUI_SPECIALISTS_USERS_DIR: '/data/droid/users',
      AIONUI_SPECIALISTS_CAPABILITY: 'stale',
    });
    expect(launch.args).toEqual(['app-server']);
    expect(launch.specialists).toBeUndefined();
    expect(Object.keys(launch.env).filter((key) => key.startsWith('AIONUI_SPECIALISTS_'))).toEqual([]);
  });
  it('removes both signing keys and combines browser and specialist configuration', () => {
    const browser = browserCodexLaunch(['app-server'], env);
    const specialists = specialistCodexLaunch(browser.args, browser.env);
    const child = browserCodexSpawn('codex', { ...browser, ...specialists });
    expect(specialists.env.AIONUI_SPECIALISTS_SIGNING_KEY).toBeUndefined();
    expect(specialists.env.AIONUI_BROWSER_SIGNING_KEY).toBeUndefined();
    expect(Object.keys(JSON.parse(child.args[1]))).toEqual(['aionui_browser', 'aionui_specialists']);
  });
  it('does not inject tools into non-app-server commands', () => {
    const launch = specialistCodexLaunch(['--version'], env);
    expect(launch.args).toEqual(['--version']);
    expect(launch.specialists).toBeUndefined();
  });
});
