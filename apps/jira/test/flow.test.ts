import { beforeEach, describe, expect, test, vi } from 'vitest';
import { apiMock, jira, kvsMock, store } from './fakes';

vi.mock('@forge/kvs', () => kvsMock);
vi.mock('@forge/api', () => apiMock);

const svc = await import('../src/service');
const demo = await import('../src/sources/demo');
const actions = await import('../src/actions');
const { DEMO } = await import('../src/generated/demo');

const file = (repo: string, path: string) => DEMO.fleet.find((r) => r.name === repo)!.files.find((f) => f.path === path)!.content;

beforeEach(() => {
  store.clear();
  jira.reset();
});

describe('Airworthy end to end, on the demo fleet with a fake Jira', () => {
  test('draft: reads the fix and proposes a validated rule', async () => {
    const d = await svc.draft('INC-7');
    expect(d.needsPullRequest).toBe(false);
    if (d.needsPullRequest) return;
    expect(d.edits[0].recommended).toBe('all-calls');
    expect(d.edits[0].options[0].checks.every((c) => c.passed)).toBe(true);
    expect(d.diff[0].hunks.flat().filter((l) => l.kind === '+').map((l) => l.text.trim())).toEqual([
      '// Without a key, a retried request posts the refund twice (INC-2291).',
      'idempotencyKey: `refund:${refund.id}`,',
    ]);
  });

  test('issue → work items → fix pushed → verified; closing by hand → reopened', async () => {
    const d = await svc.issueDirective({ issueKey: 'INC-7' });
    expect(d.id).toMatch(/^AD-\d{4}-001$/);
    expect(d.sweep.totals).toEqual({ confirmed: 6, cleared: 7, inconclusive: 1, affectedRepos: 6 });
    expect(d.sweep.grep).toMatchObject({ pattern: 'ledger.post(', hits: 14, truePositives: 3, missed: 3, noise: 10 });
    expect(d.example.after).toContain('idempotencyKey');
    expect(d.example.before).not.toContain('idempotencyKey');

    // One work item per repository that must act (6 violating + 1 to review), linked to the incident.
    const items = Object.values(d.repos).filter((r) => r.workItem);
    expect(items.map((r) => r.repo).sort()).toEqual([
      'admin-tools', 'billing-service', 'checkout-service', 'gateway-service', 'rewards-service', 'subscriptions-service', 'wallet-service',
    ]);
    expect(jira.issues.get('INC-7')!.links).toHaveLength(7);
    expect(jira.issues.get('INC-7')!.comments).toHaveLength(1);
    const checkout = d.repos['checkout-service'].workItem!.key;
    expect(jira.issues.get(checkout)!.fields.summary).toContain('[AD-');
    expect(jira.issues.get(checkout)!.fields.duedate).toBeTruthy();

    // Someone closes the checkout work item without fixing the code: Airworthy reopens it.
    await apiMock.default.asApp().requestJira(`/rest/api/3/issue/${checkout}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: '31' } }) });
    expect(jira.status(checkout)).toBe('done');
    expect(await svc.onWorkItemUpdated(checkout)).toBe('reopened');
    expect(jira.status(checkout)).toBe('new');

    // A merge check on a change that still breaks the rule is blocked.
    const path = 'src/orders/place-order.ts';
    const fixed = file('checkout-service', path).replace('    reference: order.id,\n', '    reference: order.id,\n    idempotencyKey: `order:${order.id}`,\n');
    expect(fixed).not.toBe(file('checkout-service', path));
    const blocked = await svc.checkAgainstDirectives([{ path, content: file('checkout-service', path) }]);
    expect(blocked.passed).toBe(false);
    expect(blocked.message).toContain('Blocked by AD-');
    expect((await svc.checkAgainstDirectives([{ path, content: fixed }])).passed).toBe(true);

    // The fix is pushed: re-inspection verifies it and closes the work item itself.
    await demo.setDemoFile('checkout-service', path, fixed);
    const r = await svc.reinspect(d.id, 'checkout-service', { event: 'Push to main' });
    expect(r.previous).toBe('affected');
    expect(r.repo.state).toBe('verified');
    expect(jira.status(checkout)).toBe('done');
    expect(JSON.stringify(jira.issues.get(checkout)!.comments.at(-1))).toContain('Verified by Airworthy');

    // The bug comes back: regression, the work item reopens.
    await demo.setDemoFile('checkout-service', path, file('checkout-service', path));
    const again = await svc.reinspect(d.id, 'checkout-service');
    expect(again.repo.state).toBe('affected');
    expect(jira.status(checkout)).toBe('new');
  });

  test('a review-only work item can be accepted by a person', async () => {
    const d = await svc.issueDirective({ issueKey: 'INC-7' });
    const key = d.repos['admin-tools'].workItem!.key;
    await apiMock.default.asApp().requestJira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: '31' } }) });
    expect(await svc.onWorkItemUpdated(key)).toBe('review accepted');
    expect(jira.status(key)).toBe('done');
  });

  test('Rovo / MCP actions', async () => {
    expect((await actions.listDirectivesAction()).directives).toEqual([]);
    const d = await svc.issueDirective({ issueKey: 'INC-7' });
    const list = await actions.listDirectivesAction();
    expect(list.directives[0]).toMatchObject({ id: d.id, status: 'active' });
    expect(list.directives[0].violating).toHaveLength(6);

    const rule = await actions.getRuleAction({ directiveId: d.id.toLowerCase() });
    expect(rule).toMatchObject({ id: d.id });
    expect((rule as any).howToComply).toContain('idempotencyKey');

    const bad = await actions.checkCodeAction({
      filePath: 'src/new-feature.ts',
      code: "import { createLedgerClient } from '@acme/ledger-client';\nconst c = createLedgerClient({});\nexport const tip = (id: string, cents: number) => c.post('/tips', { reference: id, amountCents: cents });\n",
    });
    expect(bad).toMatchObject({ passed: false });
    expect((bad as any).violations[0]).toMatchObject({ directive: d.id, line: 3, verdict: 'confirmed' });

    const good = await actions.checkCodeAction({ inputs: { code: "import { ledger } from '@acme/ledger-client';\nledger.post('/tips', { idempotencyKey: 'k' });\n" } });
    expect(good).toMatchObject({ passed: true });

    const status = await actions.fleetStatusAction({});
    expect((status as any).repositories.find((r: any) => r.repo === 'gateway-service')).toMatchObject({ state: 'affected', violations: 1 });

    const why = await actions.explainFindingAction({ directiveId: d.id, repo: 'billing-service' });
    expect((why as any).findings[0].copyOf).toContain('payments-service/src/refunds/issue-refund.ts');
  });
});
