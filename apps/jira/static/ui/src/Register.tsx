import { useEffect, useMemo, useState } from 'react';
import { call } from './api';
import {
  Banner,
  BrandMark,
  Card,
  DirectiveHeader,
  ErrorBanner,
  Example,
  FleetLegend,
  FleetMap,
  Gate,
  GrepCompare,
  Icon,
  IssueLink,
  RepoDetail,
  Rich,
  Spinner,
} from './components';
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
  const active = list?.filter((x) => x.status === 'active').length ?? 0;
  const complied = list?.filter((x) => x.status === 'complied').length ?? 0;

  return (
    <div className="page">
      <header className="page-head">
        <div className="row brand">
          <BrandMark size={40} />
          <div>
            <h1>Fix once. Fixed fleet-wide.</h1>
            <div className="subtle">Every incident fix becomes a directive: an inspection proven on the fix and enforced across every repository.</div>
          </div>
        </div>
        {list && list.length > 0 && (
          <div className="head-stats">
            <div>
              <span className="head-num">{active}</span>
              <span className="small subtle">active</span>
            </div>
            <div>
              <span className="head-num">{complied}</span>
              <span className="small subtle">complied</span>
            </div>
          </div>
        )}
      </header>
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
            {k === 'directives' && list && list.length > 0 && <span className="tab-count">{list.length}</span>}
          </button>
        ))}
      </div>
      {error && <ErrorBanner error={error} />}

      {tab === 'directives' &&
        (!list ? (
          <Spinner label="Loading directives…" />
        ) : list.length === 0 ? (
          <Empty onTry={() => setTab('editor')} />
        ) : (
          <>
            {list.length > 1 && (
              <div className="directive-picker" role="tablist" aria-label="Directives">
                {list.map((x) => (
                  <button key={x.id} className={`pick ${x.id === current ? 'active' : ''}`} onClick={() => setCurrent(x.id)} role="tab" aria-selected={x.id === current}>
                    <span className="mono">{x.id}</span>
                    <span className={`pick-dot ${x.status === 'complied' ? 'ok' : 'danger'}`} />
                  </button>
                ))}
              </div>
            )}
            {d && (
              <DirectiveDetail
                key={d.id}
                d={d}
                onChange={(n) => setList((l) => l!.map((x) => (x.id === n.id ? n : x)))}
                onDeleted={() => {
                  setCurrent(null);
                  void refresh();
                }}
              />
            )}
          </>
        ))}
      {tab === 'editor' && <FleetEditor onPushed={refresh} />}
      {tab === 'settings' && <SettingsForm />}
    </div>
  );
}

function Empty({ onTry }: { onTry: () => void }) {
  return (
    <div className="card empty">
      <BrandMark size={48} />
      <h2>No directives yet</h2>
      <p className="subtle">
        Fleetwide turns the fix for an incident into an inspection, proves it on the fix, and sweeps every repository. Issue your first directive from an incident:
      </p>
      <ol className="how">
        <li>
          <span className="how-n">1</span>
          <span>Open an incident in Jira Service Management, or any work item.</span>
        </li>
        <li>
          <span className="how-n">2</span>
          <span>
            Select <strong>Fleetwide</strong> in the work item's apps to open the panel. Fleetwide reads the fix and proposes a rule.
          </span>
        </li>
        <li>
          <span className="how-n">3</span>
          <span>
            Choose how broadly the lesson applies, then select <strong>Issue directive</strong>.
          </span>
        </li>
      </ol>
      <p className="small muted">
        Fleetwide starts in demo mode with a 14-service fleet, so it works before you connect Bitbucket.{' '}
        <button className="link-btn" onClick={onTry}>
          Look at the demo fleet
        </button>
      </p>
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
      <DirectiveHeader
        d={d}
        actions={
          <button className="btn" onClick={() => reinspect()} disabled={!!busy}>
            <Icon name="refresh" size={14} />
            {busy === '*' ? 'Inspecting…' : 'Re-inspect fleet'}
          </button>
        }
      />

      {error && <ErrorBanner error={error} />}

      <Card title="Fleet" description="Select a repository to see the evidence." actions={<FleetLegend repos={repos} />}>
        <FleetMap repos={repos} selected={selected} onSelect={setSelected} />
      </Card>

      {selected && d.repos[selected] && <RepoDetail rc={d.repos[selected]} onReinspect={() => reinspect(selected)} busy={busy === selected} />}

      <Card title="Compared with a text search" description="The same question, asked of the same code.">
        <GrepCompare d={d} />
      </Card>

      <Card title="Why this inspection can be trusted" description="Before it was issued, the rule was proven on the real fix.">
        <Gate checks={d.validation} />
        <div className="mt">
          <Example d={d} />
        </div>
      </Card>

      <div className="row mt danger-zone">
        <button
          className="link-btn small subtle-link"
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
    // Only load a file that belongs to the selected repository, and ignore answers that arrive after the selection changed.
    if (!path || !files.includes(path)) return;
    let live = true;
    setCheck(null);
    setPushed(null);
    call<{ content: string }>('demoFile', { repo, path }).then(
      (r) => {
        if (!live) return;
        setContent(r.content);
        setOriginal(r.content);
      },
      (e) => live && setError(String(e.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [repo, path, files]);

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

  const reset = async () => {
    const n = await call<number>('demoReset');
    setError(null);
    setCheck(null);
    setPushed(null);
    const r = await call<{ content: string }>('demoFile', { repo, path });
    setContent(r.content);
    setOriginal(r.content);
    if (n) onPushed();
  };

  return (
    <Card
      title="Edit the demo fleet"
      description={
        <>
          <strong>Check as pull request</strong> runs the same check as the Bitbucket merge check. <strong>Push to main</strong> saves the change and re-inspects the repository: work
          items close themselves when the code passes, and reopen if a violation comes back.
        </>
      }
    >
      <div className="editor-frame">
        <div className="editor-bar">
          <Icon name="repo" size={14} />
          <select value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository">
            {repos.map((r) => (
              <option key={r.name}>{r.name}</option>
            ))}
          </select>
          <span className="muted">/</span>
          <select value={path} onChange={(e) => setPath(e.target.value)} className="grow" aria-label="File">
            {files.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          {content !== original && <span className="lozenge warn bold">Unsaved changes</span>}
        </div>
        <textarea className="editor" spellCheck={false} value={content} onChange={(e) => setContent(e.target.value)} aria-label="File contents" />
      </div>
      <div className="row mt wrap">
        <button className="btn" disabled={!!busy} onClick={() => run('check')}>
          {busy === 'check' ? 'Checking…' : 'Check as pull request'}
        </button>
        <button className="btn primary" disabled={!!busy} onClick={() => run('push')}>
          {busy === 'push' ? 'Re-inspecting…' : 'Push to main'}
        </button>
        <span className="grow" />
        <button className="link-btn small" onClick={reset}>
          Reset the demo fleet
        </button>
      </div>
      {error && (
        <div className="mt-s">
          <ErrorBanner error={error} />
        </div>
      )}
      {check && (
        <div className="mt">
          <Banner tone={check.passed ? 'ok' : 'danger'} title={check.passed ? 'Merge check passes.' : 'Merge blocked.'}>
            <span>{check.passed || check.violations.length === 0 ? check.message : `This change breaks ${check.violations.length === 1 ? 'a directive' : 'directives'}:`}</span>
            {check.violations.map((v, i) => (
              <div key={i} className="small mt-s">
                <code>
                  {v.file}:{v.line}
                </code>{' '}
                <span className="ad-id">{v.directive}</span> <Rich text={v.reason} />
              </div>
            ))}
          </Banner>
        </div>
      )}
      {pushed && (
        <div className="mt stack">
          {pushed.length === 0 && <Banner tone="info">Saved. No directives yet, so nothing to re-inspect.</Banner>}
          {pushed.map((p) => (
            <Banner key={p.directive} tone={p.state === 'verified' || p.state === 'clear' ? 'ok' : p.state === 'review' ? 'warn' : 'danger'}>
              <span className="ad-id">{p.directive}</span> <strong>{repo}</strong>: {p.previous} → <strong>{p.state}</strong>
              {p.workItem && p.previous !== p.state && (
                <>
                  {' '}
                  · work item <IssueLink k={p.workItem} /> {p.state === 'verified' ? 'closed by Fleetwide' : p.state === 'affected' ? 'reopened' : 'updated'}
                </>
              )}
            </Banner>
          ))}
        </div>
      )}
    </Card>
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
    <div className="settings">
      <Card title="Repositories" description="Where Fleetwide inspects code.">
        <div className="field">
          <label htmlFor="source">Repositories come from</label>
          <select id="source" value={s.source} onChange={(e) => setS({ ...s, source: e.target.value as Settings['source'] })}>
            <option value="demo">Demo fleet (Acme Pay, 14 services, bundled)</option>
            <option value="bitbucket">Bitbucket Cloud workspace</option>
          </select>
        </div>
        {s.source === 'bitbucket' && (
          <>
            <div className="field">
              <label htmlFor="workspace">Bitbucket workspace</label>
              <input id="workspace" type="text" value={s.workspace ?? ''} onChange={(e) => setS({ ...s, workspace: e.target.value.trim() })} placeholder="acme-pay" />
            </div>
            <div className="field">
              <label htmlFor="filter">Only repositories matching (regular expression, optional)</label>
              <input id="filter" type="text" value={s.repoFilter ?? ''} onChange={(e) => setS({ ...s, repoFilter: e.target.value })} placeholder="-service$" />
            </div>
            <p className="help">
              Bitbucket access uses the encrypted variables <code>BITBUCKET_TOKEN</code>, or <code>BITBUCKET_EMAIL</code> and <code>BITBUCKET_API_TOKEN</code>, set with{' '}
              <code>forge variables set --encrypt</code>.
            </p>
          </>
        )}
      </Card>

      <Card title="Work items" description="Where directive work items are created.">
        <div className="field-row">
          <div className="field">
            <label htmlFor="project">Project for work items</label>
            <input id="project" type="text" value={s.projectKey ?? ''} onChange={(e) => setS({ ...s, projectKey: e.target.value.trim().toUpperCase() })} placeholder="PAY" />
            <span className="help">Leave blank to use the incident's project.</span>
          </div>
          <div className="field">
            <label htmlFor="type">Work item type</label>
            <input id="type" type="text" value={s.issueType ?? 'Task'} onChange={(e) => setS({ ...s, issueType: e.target.value })} />
          </div>
        </div>
      </Card>

      <Card title="Code owners → Jira assignees" description="Fleetwide routes each work item to the owner of the repository, from CODEOWNERS.">
        <div className="field">
          <label htmlFor="owners">One per line: handle account-id</label>
          <textarea id="owners" className="editor small-editor" value={owners} onChange={(e) => setOwners(e.target.value)} placeholder="@acme/checkout-orders 5b10ac8d82e05b22cc7d4ef5" />
        </div>
      </Card>

      {guardUrl && (
        <Card title="Fleetwide Guard for Bitbucket" description="Pair the Bitbucket merge check with this site: set this URL as FLEETWIDE_URL in the Guard app.">
          <code className="copy-box">{guardUrl}</code>
        </Card>
      )}

      <div className="row save-bar">
        <button className="btn primary" onClick={save}>
          Save
        </button>
        {saved && (
          <span className="lozenge ok bold">
            <Icon name="check" size={12} />
            Saved
          </span>
        )}
      </div>
      {error && (
        <div className="mt-s">
          <ErrorBanner error={error} />
        </div>
      )}
    </div>
  );
}
