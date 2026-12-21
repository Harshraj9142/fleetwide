import type { Fix, Repo } from '@fleetwide/engine';
import type { PullRequestInfo } from '../types';

export interface LoadedRepo {
  repo: Repo;
  /** Commit (or content hash, for the demo fleet) the snapshot was taken at. */
  commit: string;
}

export interface FixRef {
  repo: string;
  pr: number | string;
}

/** Where repositories come from: the bundled demo fleet, or a Bitbucket workspace. */
export interface FleetSource {
  readonly kind: 'demo' | 'bitbucket';
  listRepos(): Promise<string[]>;
  loadRepo(name: string): Promise<LoadedRepo>;
  loadFix(ref: FixRef): Promise<{ fix: Fix; pullRequest: PullRequestInfo }>;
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

export function contentHash(files: { path: string; content: string }[]): string {
  let h = 0x811c9dc5;
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const s = f.path + '\0' + f.content;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}
