// Local preview: the real UI and the real backend, with in-memory Forge storage and a fake Jira.
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const backend = await createServer({
  root: here('..'),
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { '@forge/kvs': here('./forge-kvs.ts'), '@forge/api': here('./forge-api.ts'), '@forge/resolver': here('./forge-resolver.ts') } },
});
await backend.ssrLoadModule('/src/index.ts');
const { definitions } = await backend.ssrLoadModule('/preview/forge-resolver.ts');
const { jira } = await backend.ssrLoadModule('/test/fakes.ts');
jira.reset();

const ui = await createServer({
  root: here('../static/ui'),
  configFile: false,
  plugins: [
    react(),
    {
      name: 'fleetwide-preview-backend',
      configureServer(server) {
        server.middlewares.use('/__invoke', (req, res) => {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', async () => {
            const { name, payload, issueKey } = JSON.parse(body || '{}');
            const fn = definitions.get(name);
            const out = fn ? await fn({ payload, context: { extension: issueKey ? { issue: { key: issueKey } } : {}, siteUrl: 'https://acme.atlassian.net', accountId: 'preview' } }) : { ok: false, error: `no resolver ${name}` };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(out));
          });
        });
        server.middlewares.use('/__jira', (_req, res) => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify([...jira.issues.values()].map((i) => ({ key: i.key, summary: i.fields.summary, status: i.fields.status.name, comments: i.comments.length }))));
        });
      },
    },
  ],
  resolve: { alias: { '@forge/bridge': here('./bridge.ts') } },
  server: { port: Number(process.env.PORT ?? 5173), strictPort: true },
});
await ui.listen();
ui.printUrls();
