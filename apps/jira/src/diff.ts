export interface DiffLine {
  kind: ' ' | '+' | '-';
  text: string;
  oldLine?: number;
  newLine?: number;
}

/** Line diff (LCS), returned as hunks with a few lines of context. Fine for files of a few thousand lines. */
export function diffHunks(before: string, after: string, context = 3): DiffLine[][] {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length;
  const m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) lines.push({ kind: ' ', text: a[i], oldLine: ++i, newLine: ++j });
    else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) lines.push({ kind: '+', text: b[j], newLine: ++j });
    else lines.push({ kind: '-', text: a[i], oldLine: ++i });
  }
  const hunks: DiffLine[][] = [];
  let cur: DiffLine[] = [];
  let lastChange = -Infinity;
  lines.forEach((l, idx) => {
    if (l.kind !== ' ') {
      if (idx - lastChange > context * 2 + 1 && cur.length) {
        hunks.push(cur);
        cur = [];
      }
      if (!cur.length) for (let k = Math.max(0, idx - context); k < idx; k++) cur.push(lines[k]);
      cur.push(l);
      lastChange = idx;
    } else if (cur.length && idx - lastChange <= context) cur.push(l);
  });
  if (cur.length) hunks.push(cur);
  return hunks;
}

/** The lines of the call starting at `line`, up to its closing parenthesis. */
export function statementAt(content: string, line: number, maxLines = 14): string {
  const all = content.split('\n');
  const out: string[] = [];
  let depth = 0;
  let opened = false;
  for (let k = line - 1; k < all.length && out.length < maxLines; k++) {
    const l = all[k];
    out.push(l);
    for (const ch of l) {
      if (ch === '(') {
        depth++;
        opened = true;
      } else if (ch === ')') depth--;
    }
    if (opened && depth <= 0) break;
  }
  const indent = Math.min(...out.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length));
  return out.map((l) => l.slice(indent)).join('\n');
}
