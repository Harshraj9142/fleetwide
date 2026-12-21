import { useEffect, useMemo, useState } from 'react';
import { call } from './api';
import { ErrorBanner, Example, FleetMap, Gate, GrepCompare, IssueLink, RepoDetail, Rich, Spinner, Stats } from './components';
import type { CheckResult, DirectiveRecord, Settings } from './types';

type Tab = 'directives' | 'editor' | 'settings';

/** Global page: the register of directives, the demo fleet editor, and settings. */
export function Register() {
  const [tab, setTab] = useState<Tab>('directives');
  const [list, setList] = useState<DirectiveRecord[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const l = await call<DirectiveRecord[]>('list');
      setList(l);
      if (!current && l.length) setCurrent(l[0].id);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };
  useEffect(() => {
    void refresh();
  }, []);

  const d = list?.find((x) => x.id === current) ?? null;

  return (
    <div className="page">
      <div className="row spread">
        <div>
          <h1>Airworthy</h1>
          <div className="subtle">Fix once. Fixed everywhere. Proven in code.</div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {(
          [
            ['directives', 'Directives'],
            ['editor', 'Try it: edit the fleet'],
            ['settings', 'Settings'],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)} role="tab" aria-selected={tab === k}>
            {label}
          </button>
        ))}
      </div>
      {error && <ErrorBanner error={error} />}

      {tab === 'directives' &&
        (!list ? (
          <Spinner label="Loading directives…" />
        ) : list.length === 0 ? (
          <Empty />
        ) : (
          <>
            {list.length > 1 && (
              <div className="row wrap" style={{ marginBottom: 12 }}>
                {list.map((x) => (
                  <button key={x.id} className={`btn ${x.id === current ? 'primary' : ''}`} onClick={() => setCurrent(x.id)}>
                    {x.id}
                  </button>
                ))}
              </div>
            )}
            {d && <DirectiveDetail d={d} onChange={(n) => setList((l) => l!.map((x) => (x.id === n.id ? n : x)))} onDeleted={() => { setCurrent(null); void refresh(); }} />}
          </>
        ))}
      {tab === 'editor' && <FleetEditor onPushed={refresh} />}
      {tab === 'settings' && <SettingsForm />}
    </div>
  );
}

function Empty() {
  return (
    <div className="card">
      <h2>No directives yet</h2>
      <p className="subtle">
        Open an incident in Jira Service Management, find the <strong>Airworthy</strong> panel, and issue a directive from the fix that resolved it. Airworthy turns the fix
        into an inspection, proves it on the fix, and sweeps every repository.
      </p>
    </div>
  );
}

function Progress({ d }: { d: DirectiveRecord }) {
  const repos = Object.values(d.repos).filter((r) => r.state !== 'clear' || r.workItem);
  const n = (s: string) => repos.filter((r) => r.state === s).length;
  const total = Math.max(repos.length, 1);
  return (
    <div>
      <div className="progress" role="img" aria-label={`${n('verified')} of ${repos.length} verified`}>
        <span style={{ width: `${(n('verified') / total) * 100}%`, background: 'var(--ok-bold)' }} />
        <span style={{ width: `${(n('review') / total) * 100}%`, background: 'var(--warn-bold)' }} />
        <span style={{ width: `${(n('affected') / total) * 100}%`, background: 'var(--danger-bold)' }} />
      </div>
      <div className="small subtle mt-s">
        {n('verified')} verified · {n('review')} to review · {n('affected')} violating
      </div>
    </div>
  );
}

function DirectiveDetail({ d, onChange, onDeleted }: { d: DirectiveRecord; onChange: (d: DirectiveRecord) => void; onDeleted: () => void }) {
  const repos = Object.values(d.repos);
  const firstOpen = repos.find((r) => r.state === 'affected')?.repo;
  const [selected, setSelected] = useState<string | undefined>(firstOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reinspect = async (repo?: string) => {
    setBusy(repo ?? '*');
    setError(null);
    try {
      onChange(await call<DirectiveRecord>('reinspect', { id: d.id, repo }));
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="card">
        <div className="row spread wrap">
          <div className="row wrap">
            <span className="ad-id">{d.id}</span>
            <span className={`badge ${d.status === 'complied' ? 'ok' : 'danger'}`}>{d.status === 'complied' ? '✓ Fleet complies' : 'Active'}</span>
            <span className="small muted">
              Issued {new Date(d.issuedAt).toLocaleDateString()} · due {d.dueDate}
            </span>
          </div>
          <div className="row">
            <button className="btn" onClick={() => reinspect()} disabled={!!busy}>
              {busy === '*' ? 'Inspecting…' : 'Re-inspect fleet'}
            </button>
          </div>
        </div>
        <div className="rule mt">
          <Rich text={d.ruleLabel} />
        </div>
        <div className="small subtle mt-s">
          Lesson from <IssueLink k={d.incident.key} /> ({d.incident.summary}), fixed in {d.pullRequest.repo} #{d.pullRequest.id}.
        </div>
        {d.incident.rootCause && <p className="small">{d.incident.rootCause}</p>}
        <div className="mt">
          <Progress d={d} />
        </div>
      </div>

      {error && <ErrorBanner error={error} />}

      <div className="card">
        <Stats d={d} />
      </div>

      <div className="card">
        <h3>Fleet</h3>
        <FleetMap repos={repos} selected={selected} onSelect={setSelected} />
      </div>

      {selected && d.repos[selected] && <RepoDetail rc={d.repos[selected]} onReinspect={() => reinspect(selected)} busy={busy === selected} />}

      <div className="card">
        <h3>Compared with a text search</h3>
        <GrepCompare d={d} />
      </div>

      <div className="card">
        <h3>Why this inspection can be trusted</h3>
        <Gate checks={d.validation} />
        <div className="mt">
          <Example d={d} />
        </div>
      </div>

      <div className="row mt">
        <button
          className="link-btn small"
          onClick={async () => {
            await call('delete', { id: d.id });
            onDeleted();
          }}
        >
          Delete this directive (work items stay in Jira)
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- demo fleet editor

function FleetEditor({ onPushed }: { onPushed: () => void }) {
  const [repos, setRepos] = useState<{ name: string; files: string[] }[]>([]);
  const [repo, setRepo] = useState('checkout-service');
  const [path, setPath] = useState('');
  const [content, setContent] = useState('');
  const [original, setOriginal] = useState('');
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [pushed, setPushed] = useState<{ directive: string; previous: string; state: string; workItem?: string }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call<{ name: string; files: string[] }[]>('demoRepos').then(setRepos, (e) => setError(String(e.message ?? e)));
  }, []);

  const files = useMemo(() => (repos.find((r) => r.name === repo)?.files ?? []).filter((f) => /\.(t|j)sx?$/.test(f)), [repos, repo]);

  useEffect(() => {
    if (!files.length) return;
    const preferred = files.find((f) => /orders|refund|topup|settle|renew|credit/.test(f)) ?? files[0];
    setPath(preferred);
  }, [files]);

  useEffect(() => {
    if (!path) return;
    setCheck(null);
    setPushed(null);
    call<{ content: string }>('demoFile', { repo, path }).then(
      (r) => {
        setContent(r.content);
        setOriginal(r.content);
      },
      (e) => setError(String(e.message ?? e)),
    );
  }, [repo, path]);

  const run = async (kind: 'check' | 'push') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'check') {
        setPushed(null);
        setCheck(await call<CheckResult>('demoCheck', { repo, path, content }));
      } else {
        setCheck(null);
        setPushed(await call('demoPush', { repo, path, content }));
        setOriginal(content);
        onPushed();
      }
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card">
      <p className="subtle" style={{ marginTop: 0 }}>
        Edit any file in the demo fleet. <strong>Check as pull request</strong> runs the same check as the Bitbucket merge check.{' '}
        <strong>Push to main</strong> saves the change and re-inspects the repository: work items close themselves when the code passes, and reopen if a violation comes back.
      </p>
      <div className="row wrap">
        <select value={repo} onChange={(e) => setRepo(e.target.value)}>
          {repos.map((r) => (
            <option key={r.name}>{r.name}</option>
          ))}
        </select>
        <select value={path} onChange={(e) => setPath(e.target.value)} className="grow">
          {files.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        {content !== original && <span className="badge warn">Unsaved changes</span>}
      </div>
      <textarea className="editor mt-s" spellCheck={false} value={content} onChange={(e) => setContent(e.target.value)} aria-label="File contents" />
      <div className="row mt-s wrap">
        <button className="btn" disabled={!!busy} onClick={() => run('check')}>
          {busy === 'check' ? 'Checking…' : 'Check as pull request'}
        </button>
        <button className="btn primary" disabled={!!busy} onClick={() => run('push')}>
          {busy === 'push' ? 'Re-inspecting…' : 'Push to main'}
        </button>
        <span className="grow" />
        <button
          className="link-btn small"
          onClick={async () => {
            const n = await call<number>('demoReset');
            setError(null);
            setCheck(null);
            setPushed(null);
            const r = await call<{ content: string }>('demoFile', { repo, path });
            setContent(r.content);
            setOriginal(r.content);
            if (n) onPushed();
          }}
        >
          Reset the demo fleet
        </button>
      </div>
      {error && <div className="mt-s"><ErrorBanner error={error} /></div>}
      {check && (
        <div className={`banner ${check.passed ? 'ok' : 'danger'} mt`}>
          <div>
            <strong>{check.passed ? 'Merge check passes.' : 'Merge blocked.'}</strong> <span>{check.message}</span>
            {check.violations.map((v, i) => (
              <div key={i} className="small mt-s">
                <code>
                  {v.file}:{v.line}
                </code>{' '}
                <span className="ad-id">{v.directive}</span> <Rich text={v.reason} />
              </div>
            ))}
          </div>
        </div>
      )}
      {pushed && (
        <div className="mt">
          {pushed.length === 0 && <div className="banner info">Saved. No directives yet, so nothing to re-inspect.</div>}
          {pushed.map((p) => (
            <div key={p.directive} className={`banner ${p.state === 'verified' || p.state === 'clear' ? 'ok' : p.state === 'review' ? 'warn' : 'danger'} mt-s`}>
              <div>
                <span className="ad-id">{p.directive}</span> <strong>{repo}</strong>: {p.previous} → <strong>{p.state}</strong>
                {p.workItem && p.previous !== p.state && (
                  <>
                    {' '}
                    · work item <IssueLink k={p.workItem} /> {p.state === 'verified' ? 'closed by Airworthy' : p.state === 'affected' ? 'reopened' : 'updated'}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- settings

function SettingsForm() {
  const [s, setS] = useState<Settings | null>(null);
  const [owners, setOwners] = useState('');
  const [saved, setSaved] = useState(false);
  const [guardUrl, setGuardUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call<Settings>('settings').then(
      (x) => {
        setS(x);
        setOwners(Object.entries(x.owners ?? {}).map(([k, v]) => `${k} ${v}`).join('\n'));
      },
      (e) => setError(String(e.message ?? e)),
    );
    call<string>('guardUrl').then(setGuardUrl, () => setGuardUrl(null));
  }, []);

  if (!s) return error ? <ErrorBanner error={error} /> : <Spinner />;

  const save = async () => {
    setError(null);
    try {
      const ownerMap = Object.fromEntries(
        owners
          .split('\n')
          .map((l) => l.trim().split(/\s+/))
          .filter((p) => p.length === 2),
      );
      setS(await call<Settings>('saveSettings', { ...s, owners: ownerMap }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };

  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <div className="field">
        <label>Repositories come from</label>
        <select value={s.source} onChange={(e) => setS({ ...s, source: e.target.value as Settings['source'] })}>
          <option value="demo">Demo fleet (Acme Pay, 14 services, bundled)</option>
          <option value="bitbucket">Bitbucket Cloud workspace</option>
        </select>
      </div>
      {s.source === 'bitbucket' && (
        <>
          <div className="field">
            <label>Bitbucket workspace</label>
            <input type="text" value={s.workspace ?? ''} onChange={(e) => setS({ ...s, workspace: e.target.value.trim() })} placeholder="acme-pay" />
          </div>
          <div className="field">
            <label>Only repositories matching (regular expression, optional)</label>
            <input type="text" value={s.repoFilter ?? ''} onChange={(e) => setS({ ...s, repoFilter: e.target.value })} placeholder="-service$" />
          </div>
          <div className="small subtle" style={{ marginBottom: 12 }}>
            Bitbucket access uses the encrypted variables <code>BITBUCKET_TOKEN</code>, or <code>BITBUCKET_EMAIL</code> and <code>BITBUCKET_API_TOKEN</code>, set with{' '}
            <code>forge variables set --encrypt</code>.
          </div>
        </>
      )}
      <div className="field">
        <label>Project for work items (blank: the incident's project)</label>
        <input type="text" value={s.projectKey ?? ''} onChange={(e) => setS({ ...s, projectKey: e.target.value.trim().toUpperCase() })} placeholder="PAY" />
      </div>
      <div className="field">
        <label>Work item type</label>
        <input type="text" value={s.issueType ?? 'Task'} onChange={(e) => setS({ ...s, issueType: e.target.value })} />
      </div>
      <div className="field">
        <label>Code owners → Jira assignees (one per line: handle account-id)</label>
        <textarea className="editor" style={{ minHeight: 90 }} value={owners} onChange={(e) => setOwners(e.target.value)} placeholder="@acme/checkout-orders 5b10ac8d82e05b22cc7d4ef5" />
      </div>
      <div className="row">
        <button className="btn primary" onClick={save}>
          Save
        </button>
        {saved && <span className="badge ok">Saved</span>}
      </div>
      {error && <div className="mt-s"><ErrorBanner error={error} /></div>}
      {guardUrl && (
        <div className="mt small subtle">
          Airworthy Guard (Bitbucket) pairing URL: <code style={{ wordBreak: 'break-all' }}>{guardUrl}</code>
        </div>
      )}
    </div>
  );
}
