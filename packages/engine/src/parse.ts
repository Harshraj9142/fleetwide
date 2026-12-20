import { parse } from '@babel/parser';
import type { File } from '@babel/types';

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const TEST_FILE = /(^|\/)(__tests__|__mocks__|tests?)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

export function isCodeFile(path: string): boolean {
  return CODE_EXT.test(path) && !path.endsWith('.d.ts') && !path.includes('node_modules/');
}

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path);
}

export function parseSource(content: string, path = 'file.ts'): File | null {
  const plugins: any[] = [];
  if (/\.[cm]?tsx?$/.test(path)) plugins.push('typescript');
  if (/\.(tsx|jsx)$/.test(path) || /\.js$/.test(path)) plugins.push('jsx');
  try {
    return parse(content, {
      sourceType: 'unambiguous',
      plugins,
      tokens: true,
      errorRecovery: true,
    }) as unknown as File;
  } catch {
    return null;
  }
}

/** Resolve a relative import (`./clients`) from `fromPath` against the repo's file list. */
export function resolveRelative(fromPath: string, spec: string, paths: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const dir = fromPath.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') dir.pop();
    else dir.push(part);
  }
  const base = dir.join('/');
  const candidates = [
    base,
    ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'].map((e) => base + e),
    ...['/index.ts', '/index.tsx', '/index.js', '/index.mjs'].map((e) => base + e),
  ];
  // Support TS-style imports that spell the output extension: './x.js' -> './x.ts'
  if (/\.[cm]?js$/.test(base)) candidates.push(base.replace(/\.([cm]?)js$/, '.$1ts'));
  return candidates.find((c) => paths.has(c)) ?? null;
}

export function lineText(content: string, line: number): string {
  return (content.split('\n')[line - 1] ?? '').trim();
}
