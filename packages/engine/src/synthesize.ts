import type { NodePath } from '@babel/traverse';
import type * as t from '@babel/types';
import { RepoAnalyzer, type MemberCall } from './analyzer.js';
import type { DetectedEdit, Fix, GeneralizationOption, Invariant } from './types.js';

/**
 * Read a fix and work out what it changed, as machine-checkable edits.
 *
 * Supported edit kinds:
 *  - required-property: a call to `<module>.<method>(...)` gained a property in an object argument
 *  - required-wrapper:  a call to `<module>.<method>(...)` became wrapped in `wrapper(...)`
 */
export function detectEdits(fix: Fix): DetectedEdit[] {
  const after = new RepoAnalyzer(fix.repo, fix.repoAfter);
  const before = after.withOverrides(fix.changes.map((c) => ({ path: c.path, content: c.before })));
  const edits: DetectedEdit[] = [];

  for (const change of fix.changes) {
    const callsBefore = groupCalls(before.memberCalls(change.path));
    const callsAfter = groupCalls(after.memberCalls(change.path));

    for (const [key, afterList] of callsAfter) {
      const beforeList = callsBefore.get(key) ?? [];
      afterList.forEach((a, i) => {
        const b = beforeList[i];
        if (!b) return;
        // (1) property added to an object argument
        const aArgs = a.path.node.arguments;
        const bArgs = b.path.node.arguments;
        for (let idx = 0; idx < aArgs.length; idx++) {
          const aArg = aArgs[idx];
          if (aArg?.type !== 'ObjectExpression') continue;
          const bArg = bArgs[idx];
          const beforeKeys = bArg?.type === 'ObjectExpression' ? objectKeys(bArg) : new Set<string>();
          for (const k of objectKeys(aArg)) {
            if (beforeKeys.has(k)) continue;
            edits.push({
              invariant: { kind: 'required-property', target: { module: a.module, method: a.method }, argIndex: idx, property: k },
              file: change.path,
              line: a.line,
              literal: firstLiteral(a.path.node),
              description: `The fix added \`${k}\` to the ${ordinal(idx)} argument of \`${a.method}()\` from \`${a.module}\` in \`${a.functionName}()\`.`,
            });
          }
        }
        // (2) call became wrapped
        const wrapAfter = wrapperOf(a.path);
        const wrapBefore = wrapperOf(b.path);
        if (wrapAfter && wrapAfter !== wrapBefore) {
          edits.push({
            invariant: { kind: 'required-wrapper', target: { module: a.module, method: a.method }, wrapper: wrapAfter },
            file: change.path,
            line: a.line,
            literal: firstLiteral(a.path.node),
            description: `The fix wrapped \`${a.method}()\` from \`${a.module}\` in \`${wrapAfter}()\` in \`${a.functionName}()\`.`,
          });
        }
      });
    }
  }
  return dedupe(edits);
}

/** How broadly should the lesson apply? The directive owner chooses, with evidence. */
export function generalizations(edit: DetectedEdit): GeneralizationOption[] {
  const inv = edit.invariant;
  const target = `\`${inv.target.module}\` → \`.${inv.target.method}()\``;
  const what = inv.kind === 'required-property' ? `must pass \`${inv.property}\`` : `must run inside \`${inv.wrapper}()\``;
  const options: GeneralizationOption[] = [
    { id: 'all-calls', label: `Every call to ${target} ${what}`, invariant: { ...inv, literalFilter: undefined } as Invariant },
  ];
  if (edit.literal !== undefined) {
    options.push({
      id: 'same-endpoint',
      label: `Only calls to ${target} with \`'${edit.literal}'\` ${what}`,
      invariant: { ...inv, literalFilter: { argIndex: 0, value: edit.literal } } as Invariant,
    });
  }
  return options;
}

// ---------------------------------------------------------------- helpers

function groupCalls(calls: MemberCall[]): Map<string, MemberCall[]> {
  const m = new Map<string, MemberCall[]>();
  for (const c of calls) {
    const key = `${c.module}|${c.method}|${c.functionName}`;
    const list = m.get(key) ?? [];
    list.push(c);
    m.set(key, list);
  }
  return m;
}

function objectKeys(o: t.ObjectExpression): Set<string> {
  const keys = new Set<string>();
  for (const p of o.properties) {
    if ((p.type === 'ObjectProperty' || p.type === 'ObjectMethod') && !p.computed) {
      if (p.key.type === 'Identifier') keys.add(p.key.name);
      else if (p.key.type === 'StringLiteral') keys.add(p.key.value);
    }
  }
  return keys;
}

function firstLiteral(call: t.CallExpression | t.OptionalCallExpression): string | undefined {
  const a = call.arguments[0];
  if (a?.type === 'StringLiteral') return a.value;
  if (a?.type === 'TemplateLiteral' && a.expressions.length === 0) return a.quasis.map((q) => q.value.cooked).join('');
  return undefined;
}

function wrapperOf(p: NodePath): string | null {
  let cur: NodePath | null = p.parentPath;
  while (cur && !cur.isProgram() && !cur.isFunctionDeclaration()) {
    if ((cur.isCallExpression() || cur.isOptionalCallExpression()) && cur.node.callee.type === 'Identifier') {
      return cur.node.callee.name;
    }
    cur = cur.parentPath;
  }
  return null;
}

function ordinal(i: number): string {
  return ['first', 'second', 'third', 'fourth'][i] ?? `#${i + 1}`;
}

function dedupe(edits: DetectedEdit[]): DetectedEdit[] {
  const seen = new Set<string>();
  return edits.filter((e) => {
    const k = JSON.stringify(e.invariant);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
