import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { apiMock, jira, kvsMock, store } from './fakes';

vi.mock('@forge/kvs', () => kvsMock);
vi.mock('@forge/api', () => ({ ...apiMock, webTrigger: { getUrl: async () => 'https://x.hello.atlassian-dev.net/guard' } }));
vi.mock('@forge/resolver', () => ({ default: class { define() {} getDefinitions() { return {}; } } }));

const { guardWebtrigger } = await import('../src/index');
const svc = await import('../src/service');
const { DEMO } = await import('../src/generated/demo');

/** Signs exactly like Fleetwide Guard (apps/bitbucket/src/index.ts). */
function signed(body: unknown, secret = 's3cret', ts = String(Date.now())) {
  const payload = JSON.stringify(body);
  const sig = createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
  return { method: 'POST' as const, body: payload, path: '/', headers: { 'x-fleetwide-timestamp': [ts], 'x-fleetwide-signature': [sig] }, queryParameters: {} };
}

beforeEach(() => {
  store.clear();
  jira.reset();
  process.env.FLEETWIDE_SHARED_SECRET = 's3cret';
});

describe('Fleetwide Guard web trigger', () => {
  test('rejects unsigned, wrongly signed and stale requests', async () => {
    expect((await guardWebtrigger({ ...signed({ op: 'directives' }), headers: {} })).statusCode).toBe(401);
    expect((await guardWebtrigger(signed({ op: 'directives' }, 'wrong'))).statusCode).toBe(401);
    expect((await guardWebtrigger(signed({ op: 'directives' }, 's3cret', String(Date.now() - 10 * 60_000)))).statusCode).toBe(401);
    expect((await guardWebtrigger(signed({ op: 'directives' }))).statusCode).toBe(200);
  });

  test('merge check: blocks a change that breaks a directive, passes the fix', async () => {
    await svc.issueDirective({ issueKey: 'INC-7' });
    const repo = DEMO.fleet.find((r) => r.name === 'wallet-service')!;
    const path = 'src/topups.ts';
    const bad = await guardWebtrigger(signed({ op: 'check', repo: repo.name, changed: [path], files: repo.files }));
    expect(bad.statusCode).toBe(200);
    expect(JSON.parse(bad.body!)).toMatchObject({ passed: false });
    expect(JSON.parse(bad.body!).message).toContain('src/topups.ts:8');

    const fixedFiles = repo.files.map((f) => (f.path === path ? { ...f, content: f.content.replace('reference: sourceRef,', 'reference: sourceRef,\n    idempotencyKey: `topup:${sourceRef}`,') } : f));
    const good = await guardWebtrigger(signed({ op: 'check', repo: repo.name, changed: [path], files: fixedFiles }));
    expect(JSON.parse(good.body!)).toMatchObject({ passed: true });
  });
});
