import { describe, expect, test } from 'vitest';
import { checkCode, detectEdits, draftDirectives, ownersFor, parseCodeowners, type Invariant, type SourceFile } from '../src/index';

const RULE: Invariant = {
  kind: 'required-property',
  target: { module: '@acme/ledger-client', method: 'post' },
  argIndex: 1,
  property: 'idempotencyKey',
};

function verdicts(code: string, extra: SourceFile[] = [], path = 'src/x.ts') {
  const [{ results }] = checkCode([{ path, content: code }], [RULE], extra);
  return results.map((r) => r.verdict);
}

describe('which calls are ledger calls', () => {
  test('a local variable that happens to be called `ledger` is ignored', () => {
    expect(verdicts(`const ledger = { post(x: unknown) {} };\nledger.post('/x', {});`)).toEqual([]);
  });

  test('a parameter shadowing the import is ignored', () => {
    expect(verdicts(`import { ledger } from '@acme/ledger-client';\nexport function f(ledger: any) { return ledger.post('/x', {}); }`)).toEqual([]);
  });

  test('other libraries with a .post() method are ignored', () => {
    expect(verdicts(`import axios from 'axios';\naxios.post('/x', {});`)).toEqual([]);
  });

  test('optional chaining and bracket access are still ledger calls', () => {
    expect(verdicts(`import { ledger } from '@acme/ledger-client';\nledger?.post('/a', {});\nledger['post']('/b', {});`)).toEqual(['confirmed', 'confirmed']);
  });

  test('default, namespace, aliased, required and factory clients', () => {
    const code = `
import Ledger from '@acme/ledger-client';
import * as L from '@acme/ledger-client';
import { ledger as lc, createLedgerClient } from '@acme/ledger-client';
const { ledger: req } = require('@acme/ledger-client');
const made = createLedgerClient({ service: 'x' }).withTimeout(100);
Ledger.post('/a', {});
L.ledger.post('/b', {});
lc.post('/c', {});
req.post('/d', {});
made.post('/e', {});`;
    expect(verdicts(code)).toEqual(['confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed']);
  });

  test('a chain of local re-exports', () => {
    const extra = [
      { path: 'src/clients/ledger.ts', content: `import { LedgerClient } from '@acme/ledger-client';\nexport const client = new LedgerClient({});` },
      { path: 'src/clients/index.ts', content: `export { client as ledgerClient } from './ledger';` },
    ];
    expect(verdicts(`import { ledgerClient } from './clients';\nledgerClient.post('/a', {});`, extra)).toEqual(['confirmed']);
  });
});

describe('does the body carry the key', () => {
  const imp = `import { ledger } from '@acme/ledger-client';\n`;

  test('inline, in a variable, assigned later, or via a quoted key', () => {
    expect(
      verdicts(
        imp +
          `ledger.post('/a', { idempotencyKey: 'k' });
const b = { idempotencyKey: 'k' }; ledger.post('/b', b);
const c: any = {}; c.idempotencyKey = 'k'; ledger.post('/c', c);
ledger.post('/d', { 'idempotencyKey': 'k' });`,
      ),
    ).toEqual(['cleared', 'cleared', 'cleared', 'cleared']);
  });

  test('TypeScript wrappers are looked through', () => {
    expect(verdicts(imp + `ledger.post('/a', ({ amount: 1 } as Body));\nledger.post('/b', { idempotencyKey: 'k' } satisfies Body);`)).toEqual(['confirmed', 'cleared']);
  });

  test('a branch without the key is a violation', () => {
    expect(verdicts(imp + `declare const retry: boolean;\nledger.post('/a', retry ? { idempotencyKey: 'k' } : { amount: 1 });`)).toEqual(['confirmed']);
  });

  test('every branch with the key is safe', () => {
    expect(verdicts(imp + `declare const retry: boolean;\nledger.post('/a', retry ? { idempotencyKey: 'a' } : { idempotencyKey: 'b' });`)).toEqual(['cleared']);
  });

  test('a missing body, undefined or null is a violation', () => {
    expect(verdicts(imp + `ledger.post('/a');\nledger.post('/b', undefined);\nledger.post('/c', null);`)).toEqual(['confirmed', 'confirmed', 'confirmed']);
  });

  test('unresolvable values are inconclusive, never guessed', () => {
    expect(verdicts(imp + `import { build } from 'some-lib';\nledger.post('/a', build());\nledger.post('/b', { ...build() });\nledger.post('/c', JSON.parse('{}').body);`)).toEqual([
      'inconclusive',
      'inconclusive',
      'inconclusive',
    ]);
  });

  test('a helper that sometimes forgets the key is a violation', () => {
    expect(
      verdicts(imp + `function body(retry: boolean) { if (retry) return { idempotencyKey: 'k' }; return { amount: 1 }; }\nledger.post('/a', body(true));`),
    ).toEqual(['confirmed']);
  });

  test('parameters are traced to every caller in the repository', () => {
    const fn = imp + `export function send(body: object) { return ledger.post('/a', body); }`;
    const goodCaller = { path: 'src/a.ts', content: `import { send } from './x';\nsend({ idempotencyKey: 'k' });` };
    const badCaller = { path: 'src/b.ts', content: `import { send } from './x';\nexport function g() { return send({ amount: 1 }); }` };
    expect(verdicts(fn, [goodCaller])).toEqual(['cleared']);
    expect(verdicts(fn, [goodCaller, badCaller])).toEqual(['confirmed']);
    expect(verdicts(fn)).toEqual(['inconclusive']);
  });

  test('the literal filter narrows the rule to one endpoint', () => {
    const narrow = { ...RULE, literalFilter: { argIndex: 0, value: '/refunds' } } as Invariant;
    const [{ results }] = checkCode([{ path: 'src/x.ts', content: imp + `ledger.post('/refunds', {});\nledger.post('/charges', {});` }], [narrow]);
    expect(results.map((r) => r.line)).toEqual([2]);
  });

  test('a file that does not parse yields nothing instead of crashing', () => {
    expect(verdicts(imp + `ledger.post('/a', {`)).toEqual(expect.any(Array));
  });
});

describe('reading other kinds of fixes', () => {
  test('a call that became wrapped yields a required-wrapper rule', () => {
    const before = `import { db } from '@acme/db';\nexport async function move() {\n  await db.transfer('a', 'b');\n}\n`;
    const after = `import { db } from '@acme/db';\nimport { withLock } from './locks';\nexport async function move() {\n  await withLock('acct:a', () => db.transfer('a', 'b'));\n}\n`;
    const fix = { repo: 'r', repoAfter: [{ path: 'src/move.ts', content: after }], changes: [{ path: 'src/move.ts', before, after }] };
    const edits = detectEdits(fix);
    expect(edits.map((e) => e.invariant)).toEqual([{ kind: 'required-wrapper', target: { module: '@acme/db', method: 'transfer' }, wrapper: 'withLock' }]);
    const [draft] = draftDirectives(fix);
    expect(draft.recommended).toBe('all-calls');
    const wrapRule = draft.options[0].invariant;
    const [{ results }] = checkCode(
      [{ path: 'src/y.ts', content: `import { db } from '@acme/db';\nimport { withLock } from './locks';\ndb.transfer('x', 'y');\nwithLock('k', async () => { await db.transfer('x', 'y'); });` }],
      [wrapRule],
    );
    expect(results.map((r) => r.verdict)).toEqual(['confirmed', 'cleared']);
  });

  test('a fix with no recognisable edit yields no rule (and no guess)', () => {
    const before = `export const a = 1;\n`;
    const after = `export const a = 2;\n`;
    expect(detectEdits({ repo: 'r', repoAfter: [{ path: 'a.ts', content: after }], changes: [{ path: 'a.ts', before, after }] })).toEqual([]);
  });
});

describe('CODEOWNERS', () => {
  const rules = parseCodeowners(`# comment\n*  @org/all\n*.js @org/js\n/src/payments/ @org/pay  # inline comment\ndocs/ @org/docs\nsrc/**/legacy/* @org/legacy\n`);
  test.each([
    ['README.md', ['@org/all']],
    ['lib/x.js', ['@org/js']],
    ['src/payments/refund.ts', ['@org/pay']],
    ['packages/a/docs/guide.md', ['@org/docs']],
    ['src/a/b/legacy/old.ts', ['@org/legacy']],
    ['src/paymentsx/a.ts', ['@org/all']],
  ])('%s → %j', (path, owners) => {
    expect(ownersFor(rules, path)).toEqual(owners);
  });
});
