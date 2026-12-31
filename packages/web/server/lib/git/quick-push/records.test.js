import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQuickPushRecordsStore } from './records.js';
import { registerQuickPushRoutes } from './routes.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-records-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const record = (overrides = {}) => ({
  id: 'ses_test:1',
  stage: 'noop',
  directory: '/repo',
  repoUrl: '',
  branch: 'main',
  statusKey: 'gitView.quickPush.status.noContent',
  steps: [
    { key: 'check', status: 'done' },
    { key: 'commit', status: 'skipped' },
    { key: 'sync', status: 'skipped' },
    { key: 'push', status: 'skipped' },
  ],
  error: null,
  createdAt: 1,
  ...overrides,
});

const createRouteRegistry = () => {
  const routes = new Map();
  return {
    app: {
      get(routePath, handler) {
        routes.set(`GET ${routePath}`, handler);
      },
      post(routePath, handler) {
        routes.set(`POST ${routePath}`, handler);
      },
      put(routePath, handler) {
        routes.set(`PUT ${routePath}`, handler);
      },
      delete(routePath, handler) {
        routes.set(`DELETE ${routePath}`, handler);
      },
    },
    handler(method, routePath) {
      return routes.get(`${method} ${routePath}`);
    },
  };
};

const createMockResponse = () => {
  let statusCode = 200;
  let body = null;
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    set() {
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
};

describe('quick push records store', () => {
  it('persists records across store instances and upserts by id', async () => {
    const dataDir = createTempDir();
    const store = createQuickPushRecordsStore({ dataDir });
    await store.save('ses_test', record());
    await store.save('ses_test', record({ statusKey: 'gitView.quickPush.status.committedAndPushed' }));

    const reloaded = createQuickPushRecordsStore({ dataDir });
    const records = await reloaded.list('ses_test');
    expect(records).toHaveLength(1);
    expect(records[0].statusKey).toBe('gitView.quickPush.status.committedAndPushed');
  });

  it('keeps at most 20 records sorted newest last', async () => {
    const store = createQuickPushRecordsStore({ dataDir: createTempDir() });
    for (let index = 0; index < 25; index += 1) {
      await store.save('ses_test', record({ id: `ses_test:${index}`, createdAt: index }));
    }
    const records = await store.list('ses_test');
    expect(records).toHaveLength(20);
    expect(records[0].createdAt).toBe(5);
    expect(records[19].createdAt).toBe(24);
  });

  it('preserves contextSharedAt when a record is saved again without it', async () => {
    const store = createQuickPushRecordsStore({ dataDir: createTempDir() });
    await store.save('ses_test', record({ stage: 'failed', contextSharedAt: 42 }));
    const saved = await store.save('ses_test', record({ stage: 'failed' }));
    expect(saved.contextSharedAt).toBe(42);
  });

  it('rejects invalid session ids and drops malformed records from the file', async () => {
    const dataDir = createTempDir();
    const store = createQuickPushRecordsStore({ dataDir });
    await expect(store.save('bad/id', record())).rejects.toThrow('Not a session id');
    await expect(store.save('abc', record())).rejects.toThrow('Not a session id');

    const file = path.join(dataDir, 'quick-push-records', 'ses_test.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify([record(), { broken: true }]));
    const records = await store.list('ses_test');
    expect(records).toHaveLength(1);
  });
});

describe('quick push record routes', () => {
  it('saves and lists records through the server', async () => {
    const store = createQuickPushRecordsStore({ dataDir: createTempDir() });
    const onRecordsChanged = vi.fn();
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app, { recordsStore: store, onRecordsChanged });

    const post = registry.handler('POST', '/api/git/quick-push/records');
    const postRes = createMockResponse();
    await post({ body: { sessionId: 'ses_test', record: record() } }, postRes);
    expect(postRes.statusCode).toBe(200);
    expect(onRecordsChanged).toHaveBeenCalledWith('ses_test');

    const get = registry.handler('GET', '/api/git/quick-push/records');
    const getRes = createMockResponse();
    await get({ query: { sessionId: 'ses_test' } }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body).toMatchObject({ records: [{ id: 'ses_test:1', stage: 'noop' }] });
  });

  it('answers 501 when no record store is configured', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app);
    const get = registry.handler('GET', '/api/git/quick-push/records');
    const res = createMockResponse();
    await get({ query: { sessionId: 'ses_test' } }, res);
    expect(res.statusCode).toBe(501);
  });

  it('rejects a short session id with 400 at the route boundary', async () => {
    const store = createQuickPushRecordsStore({ dataDir: createTempDir() });
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app, { recordsStore: store });
    const get = registry.handler('GET', '/api/git/quick-push/records');
    const res = createMockResponse();
    await get({ query: { sessionId: 'abc' } }, res);
    expect(res.statusCode).toBe(400);
  });
});
