import { useEffect, useState } from 'react';
import { call } from './api';
import { DiffView, ErrorBanner, FleetMap, Gate, GrepCompare, IssueLink, Rich, SectionTitle, Spinner, Stats } from './components';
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

  if (error && !draft) return <div className="app"><ErrorBanner error={error} /></div>;
  if (!draft) return <div className="app"><Spinner label="Reading the fix…" /></div>;

  if (draft.needsPullRequest) {
    return (
      <div className="app">
        <div className="card">
          <SectionTitle step={1}>Which pull request fixed {draft.incident.key}?</SectionTitle>
          <p className="subtle">Fleetwide reads the fix and turns it into an inspection for every repository.</p>
          <div className="row">
            <input type="text" className="grow" placeholder="https://bitbucket.org/workspace/repo/pull-requests/42" value={prUrl} onChange={(e) => setPrUrl(e.target.value)} />
            <button className="btn primary" disabled={!prUrl} onClick={() => load(prUrl)}>
              Read the fix
            </button>
          </div>
          {error && <div className="mt-s"><ErrorBanner error={error} /></div>}
        </div>
      </div>
    );
  }

  const edit = draft.edits?.[0];
  const pr = draft.pullRequest!;

  if (issued) return <Issued d={issued} selectedRepo={selectedRepo} onSelect={setSelectedRepo} />;

  return (
    <div className="app">
      {draft.source === 'demo' && (
        <div className="banner info small" style={{ marginBottom: 12 }}>
          Demo mode: Fleetwide is using the bundled Acme Pay fleet (14 services) and the fix for its double-refund incident. Switch to Bitbucket in Fleetwide settings.
        </div>
      )}

      <div className="card">
        <SectionTitle step={1} done>
          The fix
        </SectionTitle>
        <div className="row wrap small subtle" style={{ marginBottom: 8 }}>
          <strong className="subtle">
            {pr.repo} #{pr.id}
          </strong>
          <span>{pr.title}</span>
          {pr.author && <span className="muted">by {pr.author}</span>}
        </div>
        {draft.diff && <DiffView files={draft.diff} />}
      </div>

      <div className="card">
        <SectionTitle step={2} done={!!edit}>
          What Fleetwide learned
        </SectionTitle>
        {!edit && <div className="banner warn">Fleetwide could not derive a checkable rule from this fix, so it will not guess. Supported fixes add a required property to a call, or wrap a call.</div>}
        {edit && (
          <>
            <p style={{ marginTop: 0 }}>
              <Rich text={edit.description} />
            </p>
            <p className="small subtle">Choose how broadly the lesson applies. A rule can only be issued if it passes the validation gate on the fix itself.</p>
            {edit.options.map((o) => (
              <div
                key={o.id}
                className={`option ${optionId === o.id ? 'selected' : ''} ${o.passed ? '' : 'invalid'}`}
                onClick={() => o.passed && setOptionId(o.id)}
                role="radio"
                aria-checked={optionId === o.id}
              >
                <div className="row spread">
                  <span className="rule">
                    <Rich text={o.label} />
                  </span>
                  {o.id === edit.recommended && <span className="badge info">Recommended</span>}
                  {!o.passed && <span className="badge danger">Failed the gate</span>}
                </div>
                <Gate checks={o.checks} />
              </div>
            ))}
          </>
        )}
      </div>

      <div className="card">
        <SectionTitle step={3}>Issue the directive</SectionTitle>
        <p className="small subtle" style={{ marginTop: 0 }}>
          Fleetwide inspects every repository, opens a work item for each owner with a due date from the incident's severity ({draft.incident.severity}), and closes each one
          only when the code passes.
        </p>
        <div className="row">
          <button className="btn primary big" disabled={!optionId || issuing} onClick={issue}>
            {issuing ? 'Issuing…' : 'Issue directive'}
          </button>
          {issuing && <Spinner label="Inspecting every repository and opening work items…" />}
        </div>
        {error && <div className="mt-s"><ErrorBanner error={error} /></div>}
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
      <div className="card">
        <div className="row spread wrap">
          <div className="row wrap">
            <span className="ad-id">{d.id}</span>
            <span className="rule">
              <Rich text={d.ruleLabel} />
            </span>
          </div>
          <span className={`badge ${d.status === 'complied' ? 'ok' : 'danger'}`}>{d.status === 'complied' ? '✓ Fleet complies' : 'Active'}</span>
        </div>
        <p className="small subtle">{d.summary}</p>
        <Stats d={d} />
      </div>

      <div className="card">
        <h3>Fleet</h3>
        <FleetMap repos={repos} selected={selectedRepo} onSelect={onSelect} />
        {sel && (
          <div className="mt small">
            <strong>{sel.repo}</strong>:{' '}
            {sel.findings.filter((f) => f.verdict !== 'cleared').map((f, i) => (
              <div key={i} className="mt-s">
                <code>
                  {f.file}:{f.line}
                </code>{' '}
                <Rich text={f.reason} />
              </div>
            ))}
            {sel.findings.every((f) => f.verdict === 'cleared') && <span className="muted">every call is safe.</span>}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Compared with a text search</h3>
        <GrepCompare d={d} />
      </div>

      {tracked.length > 0 && (
        <div className="card">
          <h3>Work items</h3>
          {tracked.map((r) => (
            <div key={r.repo} className="row spread small" style={{ padding: '4px 0' }}>
              <span>
                <IssueLink k={r.workItem!.key} /> · {r.repo}
              </span>
              <span className="muted">{r.owners.join(', ')}</span>
            </div>
          ))}
          <p className="small muted">Due {d.dueDate}. Open Fleetwide from the Apps menu to follow the fleet.</p>
        </div>
      )}
    </div>
  );
}
