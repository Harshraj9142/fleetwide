import { describe, expect, test } from 'vitest';
// @ts-ignore: plain JS loader
import { loadDemo } from '../../demo-fleet/load.mjs';
import { draftDirectives } from '@airworthy/engine';
import { BitbucketSource, parsePullRequestUrl, type BitbucketTransport } from '../src/index';

/** A fake Bitbucket Cloud REST API serving the demo fleet, with pagination. */
function fakeBitbucket(): { get: BitbucketTransport; calls: string[] } {
  const { fleet, fix } = loadDemo();
  const calls: string[] = [];
  const HEAD = 'a'.repeat(40);
  const PR_HEAD = 'b'.repeat(40);
  const BASE = 'c'.repeat(40);
  const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const notFound = () => ({ ok: false, status: 404, text: async () => '{"error":"not found"}' });
  const files = (repo: string, commit: string) => {
    const r = fleet.find((x: any) => x.name === repo)!;
    if (repo === fix.repo && commit === BASE) return r.files.map((f: any) => fix.changes.find((c: any) => c.path === f.path) ? { path: f.path, content: fix.changes.find((c: any) => c.path === f.path).before } : f);
    return r.files;
  };
  const get: BitbucketTransport = async (path) => {
    calls.push(path);
    const [p, qs] = path.split('?');
    const q = new URLSearchParams(qs);
    let m: RegExpMatchArray | null;
    if ((m = p.match(/^\/2\.0\/repositories\/acme$/))) {
      const names = fleet.map((r: any) => r.name);
      const page = Number(q.get('page') ?? 1);
      const slice = names.slice((page - 1) * 10, page * 10);
      return ok({ values: slice.map((slug: string) => ({ slug })), next: page * 10 < names.length ? `https://api.bitbucket.org/2.0/repositories/acme?pagelen=100&page=${page + 1}&fields=next,values.slug` : undefined });
    }
    if ((m = p.match(/^\/2\.0\/repositories\/acme\/([^/]+)$/))) return ok({ mainbranch: { name: 'main' } });
    if ((m = p.match(/^\/2\.0\/repositories\/acme\/([^/]+)\/refs\/branches\/main$/))) return ok({ target: { hash: HEAD } });
    if ((m = p.match(/^\/2\.0\/repositories\/acme\/([^/]+)\/src\/([0-9a-f]{40})\/$/))) {
      return ok({ values: files(m[1], m[2]).map((f: any) => ({ path: f.path, type: 'commit_file', size: f.content.length })).concat([{ path: 'src', type: 'commit_directory' }]) });
    }
    if ((m = p.match(/^\/2\.0\/repositories\/acme\/([^/]+)\/src\/([0-9a-f]{40})\/(.+)$/))) {
      const path = m[3].split('/').map(decodeURIComponent).join('/');
      const f = files(m[1], m[2]).find((x: any) => x.path === path);
      return f ? ok(f.content) : notFound();
    }
    if ((m = p.match(/^\/2\.0\/repositories\/acme\/payments-service\/pullrequests\/482$/))) {
      return ok({ title: 'Make refund ledger postings idempotent', author: { display_name: 'Priya Raman' }, source: { commit: { hash: PR_HEAD } }, destination: { commit: { hash: HEAD } }, links: { html: { href: 'https://bitbucket.org/acme/payments-service/pull-requests/482' } } });
    }
    if (p.startsWith('/2.0/repositories/acme/payments-service/merge-base/')) return ok({ hash: BASE });
    if (p === '/2.0/repositories/acme/payments-service/pullrequests/482/diffstat') {
      return ok({ values: [{ status: 'modified', old: { path: 'src/refunds/issue-refund.ts' }, new: { path: 'src/refunds/issue-refund.ts' } }, { status: 'modified', old: { path: 'README.md' }, new: { path: 'README.md' } }] });
    }
    return notFound();
  };
  return { get, calls };
}

describe('BitbucketSource against a fake Bitbucket Cloud API', () => {
  test('lists repositories across pages, with an optional filter', async () => {
    const { get } = fakeBitbucket();
    expect(await new BitbucketSource(get, 'acme').listRepos()).toHaveLength(14);
    expect(await new BitbucketSource(get, 'acme', '-service$').listRepos()).toHaveLength(13);
  });

  test('snapshots a repository at its main branch head', async () => {
    const { get } = fakeBitbucket();
    const { repo, commit } = await new BitbucketSource(get, 'acme').loadRepo('checkout-service');
    expect(commit).toBe('a'.repeat(40));
    expect(repo.files.map((f) => f.path).sort()).toEqual(['CODEOWNERS', 'src/orders/place-order.ts', 'src/repos.ts', 'src/routes.ts', 'src/types.ts']);
  });

  test('reads a fix from a pull request (merge base → head) and derives the same rule', async () => {
    const { get, calls } = fakeBitbucket();
    const { fix, pullRequest } = await new BitbucketSource(get, 'acme').loadFix({ repo: 'payments-service', pr: 482 });
    expect(pullRequest).toMatchObject({ repo: 'payments-service', id: 482, author: 'Priya Raman', changedFiles: ['src/refunds/issue-refund.ts'] });
    expect(fix.changes[0].before).not.toContain('idempotencyKey');
    expect(fix.changes[0].after).toContain('idempotencyKey');
    expect(calls.some((c) => c.includes(`/src/${'c'.repeat(40)}/src/refunds/issue-refund.ts`))).toBe(true);
    const [draft] = draftDirectives(fix);
    expect(draft.recommended).toBe('all-calls');
  });

  test('parses pull request links', () => {
    expect(parsePullRequestUrl('https://bitbucket.org/acme/payments-service/pull-requests/482/diff')).toEqual({ workspace: 'acme', repo: 'payments-service', pr: 482 });
    expect(parsePullRequestUrl('https://github.com/a/b/pull/1')).toBeNull();
  });
});
