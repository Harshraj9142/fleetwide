import type { SourceFile } from './types.js';

export interface OwnerRule {
  pattern: string;
  owners: string[];
  line: number;
}

/** Locations Bitbucket and GitHub read CODEOWNERS from, in priority order. */
export const CODEOWNERS_PATHS = ['CODEOWNERS', '.bitbucket/CODEOWNERS', '.github/CODEOWNERS', 'docs/CODEOWNERS'];

export function findCodeowners(files: SourceFile[]): SourceFile | undefined {
  for (const p of CODEOWNERS_PATHS) {
    const f = files.find((x) => x.path === p);
    if (f) return f;
  }
  return undefined;
}

export function parseCodeowners(text: string): OwnerRule[] {
  const rules: OwnerRule[] = [];
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) return;
    const [pattern, ...owners] = line.split(/\s+/);
    if (pattern && owners.length) rules.push({ pattern, owners, line: i + 1 });
  });
  return rules;
}

/** Owners of a path: the last matching rule wins, as in Bitbucket and GitHub. */
export function ownersFor(rules: OwnerRule[], path: string): string[] {
  let owners: string[] = [];
  for (const r of rules) if (matches(r.pattern, path)) owners = r.owners;
  return owners;
}

function matches(pattern: string, path: string): boolean {
  let p = pattern;
  const anchored = p.startsWith('/') || p.replace(/\/$/, '').includes('/');
  p = p.replace(/^\//, '');
  const dirOnly = p.endsWith('/');
  if (dirOnly) p = p.slice(0, -1);
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') {
      re += '.*';
      i++;
      if (p[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const prefix = anchored ? '^' : '(^|.*/)';
  // A directory or a plain name also matches everything below it.
  return new RegExp(`${prefix}${re}(/.*)?$`).test(path) && (!dirOnly || new RegExp(`${prefix}${re}/`).test(path));
}
