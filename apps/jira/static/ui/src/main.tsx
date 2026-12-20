import { view } from '@forge/bridge';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Spinner } from './components';
import { Panel } from './Panel';
import { Register } from './Register';
import './styles.css';

function App() {
  const [context, setContext] = useState<any>(null);
  useEffect(() => {
    void view.theme.enable().catch(() => undefined);
    view.getContext().then(setContext, () => setContext({}));
  }, []);
  if (!context) return <div className="app"><Spinner /></div>;
  const issueKey = context.extension?.issue?.key;
  return issueKey ? <Panel issueKey={issueKey} /> : <Register />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
