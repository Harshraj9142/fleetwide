import { useEffect, useState } from 'react';
import { call } from './api';
import {
  Banner,
  Card,
  DiffView,
  DirectiveHeader,
  ErrorBanner,
  FleetLegend,
  FleetMap,
  formatDate,
  Gate,
  GrepCompare,
  Icon,
  IssueLink,
  Rich,
  SectionTitle,
  Spinner,
  StateBadge,
} from './components';
import type { DirectiveRecord, DraftView } from './types';

/** Incident issue panel: read the fix, choose the rule, issue the directive. */
export function Panel({ issueKey }: { issueKey: string }) {
  const [draft, setDraft] = useState<DraftView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prUrl, setPrUrl] = useState('');
  const [optionId, setOptionId] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState<DirectiveRecord | null>(null);
  const [selectedRepo, setSelectedRepo] = useState<string | undefined>();

  const load = async (url?: string) => {
    setError(null);
    try {
      const d = await call<DraftView>('draft', { issueKey, prUrl: url });
      setDraft(d);
      const e = d.edits?.[0];
      setOptionId(e?.recommended ?? null);
      if (d.existing.length) setIssued(await call<DirectiveRecord>('get', { id: d.existing[0].id }));
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };

  useEffect(() => {
    void load();
  }, [issueKey]);

  const issue = async () => {
    setIssuing(true);
    setError(null);
    try {
      setIssued(await call<DirectiveRecord>('issue', { issueKey, editIndex: 0, optionId }));
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setIssuing(false);
    }
  };

  if (error && !draft)
    return (
      <div className="app">
        <ErrorBanner error={error} />
      </div>
    );
  if (!draft)
    return (
      <div className="app">
        <Spinner label="Reading the fix…" />
      </div>
    );

  if (draft.needsPullRequest) {
    return (
      <div className="app">
        <Card>
          <SectionTitle step={1}>Which pull request fixed {draft.incident.key}?</SectionTitle>
          <p className="subtle">Fleetwide reads the fix and turns it into an inspection for every repository.</p>
          <div className="row">
            <input type="text" className="grow" placeholder="https://bitbucket.org/workspace/repo/pull-requests/42" value={prUrl} onChange={(e) => setPrUrl(e.target.value)} />
            <button className="btn primary" disabled={!prUrl} onClick={() => load(prUrl)}>
              Read the fix
            </button>
          </div>
          {error && (
            <div className="mt-s">
              <ErrorBanner error={error} />
            </div>
          )}
        </Card>
      </div>
    );
  }

  const edit = draft.edits?.[0];
  const pr = draft.pullRequest!;

  if (issued) return <Issued d={issued} selectedRepo={selectedRepo} onSelect={setSelectedRepo} />;

  return (
    <div className="app">
      {draft.source === 'demo' && (
        <div className="mb">
          <Banner tone="info" title="Demo mode.">
            Fleetwide is using the bundled Acme Pay fleet (14 services) and the fix for its double-refund incident. Switch to Bitbucket in Fleetwide settings.
          </Banner>
        </div>
      )}

      <div className="steps">
        <Card className="step-card">
          <SectionTitle step={1} done>
            The fix
          </SectionTitle>
          <div className="pr-line">
            <span className="pr-ref">
              {pr.repo} #{pr.id}
            </span>
            <span>{pr.title}</span>
            {pr.author && <span className="muted">by {pr.author}</span>}
          </div>
          {draft.diff && <DiffView files={draft.diff} />}
        </Card>

        <Card className="step-card">
          <SectionTitle step={2} done={!!edit}>
            What Fleetwide learned
          </SectionTitle>
          {!edit && (
            <Banner tone="warn" title="No checkable rule.">
              Fleetwide could not derive a checkable rule from this fix, so it will not guess. Supported fixes add a required property to a call, or wrap a call.
            </Banner>
          )}
          {edit && (
            <>
              <p className="lead">
                <Rich text={edit.description} />
              </p>
              <p className="small subtle">Choose how broadly the lesson applies. A rule can only be issued if it passes the validation gate on the fix itself.</p>
              <div className="options" role="radiogroup" aria-label="Rule">
                {edit.options.map((o) => (
                  <div
                    key={o.id}
                    className={`option ${optionId === o.id ? 'selected' : ''} ${o.passed ? '' : 'invalid'}`}
                    onClick={() => o.passed && setOptionId(o.id)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && o.passed) {
                        e.preventDefault();
                        setOptionId(o.id);
                      }
                    }}
                    role="radio"
                    tabIndex={o.passed ? 0 : -1}
                    aria-checked={optionId === o.id}
                    aria-disabled={!o.passed}
                  >
                    <span className="radio" aria-hidden="true" />
                    <div className="grow">
                      <div className="row spread wrap">
                        <span className="rule">
                          <Rich text={o.label} />
                        </span>
                        {o.id === edit.recommended && <span className="lozenge info bold">Recommended</span>}
                        {!o.passed && <span className="lozenge danger bold">Failed the gate</span>}
                      </div>
                      <Gate checks={o.checks} />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card className="step-card cta">
          <SectionTitle step={3}>Issue the directive</SectionTitle>
          <ul className="will-do">
            <li>
              <Icon name="repo" size={14} />
              Inspect every repository in the fleet, following imports, aliases and helpers.
            </li>
            <li>
              <Icon name="calendar" size={14} />
              Open a work item for each owner, due by severity ({draft.incident.severity}), linked to {draft.incident.key}.
            </li>
            <li>
              <Icon name="check" size={14} />
              Close each work item only when a re-inspection of the code passes.
            </li>
          </ul>
          <div className="row wrap">
            <button className="btn primary big" disabled={!optionId || issuing} onClick={issue}>
              {issuing ? 'Issuing…' : 'Issue directive'}
              {!issuing && <Icon name="arrow" size={16} />}
            </button>
            {issuing && <Spinner label="Inspecting every repository and opening work items…" />}
          </div>
          {error && (
            <div className="mt-s">
              <ErrorBanner error={error} />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Issued({ d, selectedRepo, onSelect }: { d: DirectiveRecord; selectedRepo?: string; onSelect: (r: string) => void }) {
  const repos = Object.values(d.repos);
  const tracked = repos.filter((r) => r.workItem);
  const sel = selectedRepo ? d.repos[selectedRepo] : undefined;
  return (
    <div className="app">
      <DirectiveHeader d={d} compact />

      <Card title="Fleet" actions={<FleetLegend repos={repos} />}>
        <FleetMap repos={repos} selected={selectedRepo} onSelect={onSelect} />
        {sel && (
          <div className="selection">
            <div className="row">
              <strong>{sel.repo}</strong>
              <StateBadge state={sel.state} />
            </div>
            {sel.findings
              .filter((f) => f.verdict !== 'cleared')
              .map((f, i) => (
                <div key={i} className="small mt-s">
                  <code>
                    {f.file}:{f.line}
                  </code>{' '}
                  <Rich text={f.reason} />
                </div>
              ))}
            {sel.findings.every((f) => f.verdict === 'cleared') && <div className="small muted mt-s">Every call is safe.</div>}
          </div>
        )}
      </Card>

      <Card title="Compared with a text search" description="The same question, asked of the same code.">
        <GrepCompare d={d} />
      </Card>

      {tracked.length > 0 && (
        <Card title="Work items" description={`Due ${formatDate(d.dueDate)}. Each one closes itself when the code passes.`}>
          <table className="table">
            <thead>
              <tr>
                <th>Work item</th>
                <th>Repository</th>
                <th>State</th>
                <th>Owner</th>
              </tr>
            </thead>
            <tbody>
              {tracked.map((r) => (
                <tr key={r.repo}>
                  <td>
                    <IssueLink k={r.workItem!.key} />
                  </td>
                  <td>{r.repo}</td>
                  <td>
                    <StateBadge state={r.state} />
                  </td>
                  <td className="muted">{r.owners.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted mt-s">Open Fleetwide from the Apps menu to follow the whole fleet.</p>
        </Card>
      )}
    </div>
  );
}
