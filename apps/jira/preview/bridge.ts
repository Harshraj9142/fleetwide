// Browser stand-in for @forge/bridge: invoke() goes to the local preview server.
const q = new URLSearchParams(location.search);
export async function invoke(name: string, payload?: unknown) {
  const r = await fetch('/__invoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, payload, issueKey: q.get('issue') }) });
  return r.json();
}
export const view = {
  theme: { enable: async () => { if (q.get('theme') === 'dark') document.documentElement.setAttribute('data-color-mode', 'dark'); } },
  getContext: async () => (q.get('issue') ? { extension: { type: 'jira:issuePanel', issue: { key: q.get('issue') } }, siteUrl: 'https://acme.atlassian.net' } : { extension: { type: 'jira:globalPage' } }),
};
export const router = { open: async (u: string) => console.log('router.open', u), navigate: async (u: string) => console.log('router.navigate', u) };
