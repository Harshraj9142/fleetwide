import { readFileSync } from 'node:fs';
import { ledger } from '@acme/ledger-client';

/** Re-post entries exported from the ledger console after an outage. Usage: replay <entries.json> */
export async function replayEntries(file: string) {
  const entries = JSON.parse(readFileSync(file, 'utf8')) as Array<{ endpoint: string; body: Record<string, unknown> }>;
  for (const e of entries) {
    await ledger.post(e.endpoint, e.body);
  }
  return entries.length;
}
