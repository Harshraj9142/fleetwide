import { CODEOWNERS_PATHS, type Fix, type SourceFile } from '@fleetwide/engine';
export interface PullRequestInfo {
  repo: string;
  id: number | string;
  title: string;
  author?: string;
  url?: string;
  changedFiles: string[];
}

export interface FixRef {
  repo: string;
  pr: number | string;
}

/** Run async work over items with bounded concurrency, keeping order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** GET a Bitbucket Cloud REST path (starting with /2.0/...). */
export type BitbucketTransport = (path: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const MAX_FILE_BYTES = 200_000;
const MAX_FILES = 400;

export function enc(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Reads repositories and pull requests from a Bitbucket Cloud workspace. */
export class BitbucketSource {
  readonly kind = 'bitbucket' as const;

  constructor(
    private readonly get: BitbucketTransport,
    readonly workspace: string,
    private readonly repoFilter?: string,
  ) {}

  private async json<T>(path: string): Promise<T> {
    const res = await this.get(path);
    const body = await res.text();
    if (!res.ok) throw new Error(`Bitbucket ${res.status} for ${path.split('?')[0]}: ${body.slice(0, 200)}`);
    return JSON.parse(body) as T;
  }

  private async raw(path: string): Promise<string> {
    const res = await this.get(path);
    const body = await res.text();
    if (!res.ok) throw new Error(`Bitbucket ${res.status} for ${path}`);
    return body;
  }

  async listRepos(): Promise<string[]> {
    const names: string[] = [];
    let url: string | undefined = `/2.0/repositories/${this.workspace}?pagelen=100&fields=next,values.slug`;
    while (url) {
      const page: { next?: string; values: { slug: string }[] } = await this.json(url);
      names.push(...page.values.map((v) => v.slug));
      url = page.next ? page.next.replace(/^https:\/\/api\.bitbucket\.org/, '') : undefined;
    }
    const filter = this.repoFilter ? new RegExp(this.repoFilter) : null;
    return names.filter((n) => !filter || filter.test(n)).sort();
  }

  async headCommit(repo: string): Promise<string> {
    const info = await this.json<{ mainbranch?: { name: string } }>(`/2.0/repositories/${this.workspace}/${repo}?fields=mainbranch.name`);
    const branch = info.mainbranch?.name ?? 'main';
    const ref = await this.json<{ target: { hash: string } }>(`/2.0/repositories/${this.workspace}/${repo}/refs/branches/${enc(branch)}?fields=target.hash`);
    return ref.target.hash;
  }

  /** Every code file (and CODEOWNERS) at a commit. */
  async snapshot(repo: string, commit: string): Promise<SourceFile[]> {
    const paths: string[] = [];
    let url: string | undefined = `/2.0/repositories/${this.workspace}/${repo}/src/${commit}/?max_depth=25&pagelen=100&fields=next,values.path,values.type,values.size`;
    while (url && paths.length < MAX_FILES) {
      const page: { next?: string; values: { path: string; type: string; size?: number }[] } = await this.json(url);
      for (const v of page.values) {
        if (v.type !== 'commit_file' || (v.size ?? 0) > MAX_FILE_BYTES) continue;
        if (v.path.includes('node_modules/') || v.path.endsWith('.d.ts')) continue;
        if (CODE.test(v.path) || CODEOWNERS_PATHS.includes(v.path)) paths.push(v.path);
      }
      url = page.next ? page.next.replace(/^https:\/\/api\.bitbucket\.org/, '') : undefined;
    }
    return mapLimit(paths.slice(0, MAX_FILES), 8, async (path) => ({
      path,
      content: await this.raw(`/2.0/repositories/${this.workspace}/${repo}/src/${commit}/${enc(path)}`),
    }));
  }

  async loadRepo(name: string): Promise<{ repo: { name: string; files: SourceFile[] }; commit: string }> {
    const commit = await this.headCommit(name);
    return { repo: { name, files: await this.snapshot(name, commit) }, commit };
  }

  async fileAt(repo: string, commit: string, path: string): Promise<string | null> {
    const res = await this.get(`/2.0/repositories/${this.workspace}/${repo}/src/${commit}/${enc(path)}`);
    if (res.status === 404) return null;
    const body = await res.text();
    if (!res.ok) throw new Error(`Bitbucket ${res.status} for ${path}`);
    return body;
  }

  async loadFix(ref: FixRef): Promise<{ fix: Fix; pullRequest: PullRequestInfo }> {
    const base = `/2.0/repositories/${this.workspace}/${ref.repo}/pullrequests/${ref.pr}`;
    const pr = await this.json<{
      title: string;
      author?: { display_name: string };
      source: { commit: { hash: string } };
      destination: { commit: { hash: string } };
      links?: { html?: { href: string } };
    }>(`${base}?fields=title,author.display_name,source.commit.hash,destination.commit.hash,links.html.href`);
    const after = pr.source.commit.hash;
    let before = pr.destination.commit.hash;
    try {
      const mb = await this.json<{ hash: string }>(`/2.0/repositories/${this.workspace}/${ref.repo}/merge-base/${after}..${before}?fields=hash`);
      if (mb.hash) before = mb.hash;
    } catch {
      /* fall back to the destination commit */
    }
    const diff = await this.json<{ values: { status: string; old?: { path: string }; new?: { path: string } }[] }>(
      `${base}/diffstat?pagelen=100&fields=values.status,values.old.path,values.new.path`,
    );
    const changed = diff.values
      .filter((d) => d.new?.path && CODE.test(d.new.path) && d.status !== 'removed')
      .map((d) => ({ path: d.new!.path, oldPath: d.old?.path ?? d.new!.path }));
    const repoAfter = await this.snapshot(ref.repo, after);
    const changes = await mapLimit(changed, 6, async (c) => ({
      path: c.path,
      before: (await this.fileAt(ref.repo, before, c.oldPath)) ?? '',
      after: repoAfter.find((f) => f.path === c.path)?.content ?? (await this.fileAt(ref.repo, after, c.path)) ?? '',
    }));
    return {
      fix: { repo: ref.repo, repoAfter, changes },
      pullRequest: {
        repo: ref.repo,
        id: ref.pr,
        title: pr.title,
        author: pr.author?.display_name,
        url: pr.links?.html?.href,
        changedFiles: changes.map((c) => c.path),
      },
    };
  }
}

/** Parse https://bitbucket.org/{workspace}/{repo}/pull-requests/{id} */
export function parsePullRequestUrl(url: string): { workspace: string; repo: string; pr: number } | null {
  const m = url.trim().match(/bitbucket\.org\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)/);
  return m ? { workspace: m[1], repo: m[2], pr: Number(m[3]) } : null;
}
