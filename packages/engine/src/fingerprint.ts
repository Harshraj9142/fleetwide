import _traverse from '@babel/traverse';
import type * as t from '@babel/types';
import { enclosingFunctionName } from './analyzer.js';
import { parseSource } from './parse.js';
import type { Fingerprint } from './types.js';

const traverse: typeof _traverse = ((_traverse as any).default ?? _traverse) as typeof _traverse;

const K = 5; // k-gram length (tokens)
const W = 4; // winnowing window
const MIN_TOKENS = 25;

/**
 * Normalised token stream: identifiers -> I, literals -> L, keywords and punctuation kept.
 * This matches renamed / re-formatted copies ("Type-2 clones").
 */
function normalisedTokens(ast: t.File, start: number, end: number): string[] {
  const out: string[] = [];
  for (const tok of (ast as any).tokens ?? []) {
    if (tok.start < start || tok.end > end) continue;
    const label: string = typeof tok.type === 'string' ? tok.type : tok.type?.label ?? '';
    if (/^Comment/.test(label) || label === 'eof') continue;
    if (label === 'name' || label === 'privateName' || label === 'jsxName') out.push('I');
    else if (['string', 'num', 'bigint', 'decimal', 'regexp', 'template', 'jsxText'].includes(label)) out.push('L');
    else out.push(label);
  }
  return out;
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Winnowing (Schleimer, Wilkerson & Aiken, 2003): robust document fingerprints from k-gram hashes. */
export function winnow(tokens: string[], k = K, w = W): number[] {
  if (tokens.length < k) return [];
  const hashes: number[] = [];
  for (let i = 0; i + k <= tokens.length; i++) hashes.push(fnv1a(tokens.slice(i, i + k).join(' ')));
  if (hashes.length <= w) return [...new Set(hashes)];
  const picked = new Set<number>();
  for (let i = 0; i + w <= hashes.length; i++) {
    let minIdx = i;
    for (let j = i; j < i + w; j++) if (hashes[j] <= hashes[minIdx]) minIdx = j;
    picked.add(hashes[minIdx]);
  }
  return [...picked];
}

export function similarity(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  let inter = 0;
  for (const h of new Set(b)) if (sa.has(h)) inter++;
  return inter / (sa.size + new Set(b).size - inter);
}

/** Fingerprint every function in a file that is big enough to be meaningful. */
export function functionFingerprints(repo: string, file: string, content: string): Fingerprint[] {
  const ast = parseSource(content, file);
  if (!ast) return [];
  const out: Fingerprint[] = [];
  traverse(ast, {
    Function(p) {
      const n = p.node;
      if (n.start == null || n.end == null) return;
      const toks = normalisedTokens(ast, n.start, n.end);
      if (toks.length < MIN_TOKENS) return;
      out.push({
        repo,
        file,
        functionName: enclosingFunctionName(p),
        line: n.loc?.start.line ?? 0,
        endLine: n.loc?.end.line ?? 0,
        hashes: winnow(toks),
      });
    },
  });
  return out;
}

/** Fingerprints of the innermost meaningful functions that contain the given lines (the buggy code before the fix). */
export function fingerprintsAtLines(repo: string, file: string, content: string, lines: number[]): Fingerprint[] {
  const ast = parseSource(content, file);
  if (!ast) return [];
  const candidates: Fingerprint[] = [];
  traverse(ast, {
    Function(p) {
      const n = p.node;
      if (n.start == null || n.end == null || !n.loc) return;
      const { start, end } = n.loc;
      if (!lines.some((l) => l >= start.line && l <= end.line)) return;
      const toks = normalisedTokens(ast, n.start, n.end);
      if (toks.length < MIN_TOKENS) return;
      candidates.push({ repo, file, functionName: enclosingFunctionName(p), line: start.line, endLine: end.line, hashes: winnow(toks) });
    },
  });
  // Keep the innermost qualifying function for each line.
  return candidates.filter(
    (c) => !candidates.some((o) => o !== c && o.line >= c.line && o.endLine <= c.endLine && (o.line !== c.line || o.endLine !== c.endLine)),
  );
}
