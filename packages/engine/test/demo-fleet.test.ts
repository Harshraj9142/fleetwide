import { beforeAll, describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-ignore: plain JS loader
import { loadDemo } from '../../demo-fleet/load.mjs';
import { draftDirectives, runDirective, validate, type Fix, type Invariant, type Repo, type SweepResult } from '../src/index';

const expected: { calls: { repo: string; file: string; line: number; label: 'bug' | 'safe' | 'unknowable' }[] } = JSON.parse(
  readFileSync(new URL('../../demo-fleet/expected.json', import.meta.url), 'utf8'),
);
const k = (x: { repo: string; file: string; line: number }) => `${x.repo}:${x.file}:${x.line}`;

let fleet: Repo[];
let fix: Fix;
let rule: Invariant;
let result: SweepResult;

beforeAll(() => {
  ({ fleet, fix } = loadDemo());
  const [draft] = draftDirectives(fix);
  rule = draft.options.find((o) => o.id === draft.recommended)!.invariant;
  result = runDirective(fleet, fix, rule, { grepPattern: 'ledger.post(' });
});

describe('reading the fix', () => {
  test('derives exactly one rule: ledger.post() must pass idempotencyKey', () => {
    const drafts = draftDirectives(fix);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].edit.invariant).toEqual({
      kind: 'required-property',
      target: { module: '@acme/ledger-client', method: 'post' },
      argIndex: 1,
      property: 'idempotencyKey',
    });
    expect(drafts[0].edit.literal).toBe('/refunds');
  });

  test('offers a broad and a narrow rule, both validated, and recommends the broad one', () => {
    const [draft] = draftDirectives(fix);
    expect(draft.options.map((o) => o.id)).toEqual(['all-calls', 'same-endpoint']);
    expect(draft.options.every((o) => o.validation.passed)).toBe(true);
    expect(draft.recommended).toBe('all-calls');
  });

  test('the validation gate rejects a rule that does not capture the fix', () => {
    const wrong: Invariant = { ...rule, property: 'requestId' } as Invariant;
    const v = validate(fix, wrong);
    expect(v.passed).toBe(false);
    expect(v.checks.find((c) => c.name.startsWith('Passes'))!.passed).toBe(false);
  });

  test('the validation gate rejects a rule the fixed repo itself still breaks', () => {
    const repoAfter = [
      ...fix.repoAfter,
      { path: 'src/legacy/void.ts', content: "import { ledger } from '@acme/ledger-client';\nexport const voidCharge = (id: string) => ledger.post('/voids', { reference: id });\n" },
    ];
    const v = validate({ ...fix, repoAfter }, rule);
    expect(v.passed).toBe(false);
    expect(v.checks.find((c) => c.name.startsWith('Quiet'))!.detail).toContain('1 other call');
  });
});

describe('sweeping the fleet', () => {
  test('matches the hand-labelled ground truth exactly', () => {
    const found = new Map(result.repos.flatMap((r) => r.findings).filter((f) => !f.reason.includes('% copy')).map((f) => [k(f), f.verdict]));
    const want = new Map(expected.calls.map((c) => [k(c), c.label === 'bug' ? 'confirmed' : c.label === 'safe' ? 'cleared' : 'inconclusive']));
    expect(Object.fromEntries(found)).toEqual(Object.fromEntries(want));
  });

  test('precision and recall on the demo fleet', () => {
    const bugs = new Set(expected.calls.filter((c) => c.label === 'bug').map(k));
    const confirmed = result.repos.flatMap((r) => r.findings).filter((f) => f.verdict === 'confirmed').map(k);
    const tp = confirmed.filter((x) => bugs.has(x)).length;
    expect({ precision: tp / confirmed.length, recall: tp / bugs.size }).toEqual({ precision: 1, recall: 1 });
  });

  test('totals and per-repo status', () => {
    expect(result.totals).toEqual({ confirmed: 6, cleared: 7, inconclusive: 1, affectedRepos: 6 });
    const status = Object.fromEntries(result.repos.map((r) => [r.repo, r.status]));
    expect(status).toMatchObject({
      'billing-service': 'affected',
      'checkout-service': 'affected',
      'gateway-service': 'affected',
      'rewards-service': 'affected',
      'subscriptions-service': 'affected',
      'wallet-service': 'affected',
      'admin-tools': 'review',
      'payments-service': 'clear',
      'notifications-service': 'clear',
      'reporting-service': 'clear',
    });
  });

  test('beats grep: finds what grep misses and ignores what grep wrongly flags', () => {
    const c = result.comparison;
    expect(c.grepHits).toBe(14);
    expect(c.grepTruePositives).toBe(3);
    expect(c.grepMissed.map((f) => f.repo).sort()).toEqual(['billing-service', 'gateway-service', 'wallet-service']);
    expect(c.grepNoise).toHaveLength(10);
    // The test file and the unrelated local object called `ledger` are grep noise.
    expect(c.grepNoise.some((h) => h.file.includes('__tests__'))).toBe(true);
    expect(c.grepNoise.filter((h) => h.repo === 'reporting-service')).toHaveLength(2);
  });

  test('finds copies of the buggy function, renamed or already fixed', () => {
    const withClone = result.repos.flatMap((r) => r.findings).filter((f) => f.clone);
    expect(withClone.map((f) => [f.repo, f.verdict])).toEqual([
      ['billing-service', 'confirmed'],
      ['merchant-service', 'cleared'],
    ]);
    expect(withClone[0].clone!.similarity).toBeGreaterThanOrEqual(0.9);
  });

  test('routes each finding to its code owners', () => {
    const owners = Object.fromEntries(result.repos.map((r) => [r.repo, r.owners]));
    expect(owners['checkout-service']).toEqual(['@acme/checkout-orders']);
    expect(owners['billing-service']).toEqual(['@acme/billing']);
    expect(owners['admin-tools']).toEqual(['@acme/finance-ops']);
  });

  test('explains the cross-file caller trace', () => {
    const f = result.repos.find((r) => r.repo === 'rewards-service')!.findings[0];
    expect(f.reason).toContain('payCampaignBonus()');
    expect(f.reason).toContain('src/campaigns.ts:4');
  });

  test('runs fast enough for an interactive demo', () => {
    const t0 = performance.now();
    runDirective(fleet, fix, rule);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
