import { entries } from './db';

// Read-only: this service never moves money. Postings happen via ledger.post() in the owning service.
export async function buildDailyReport(day: string) {
  const rows = await entries.query('select account, sum(amount_cents) as total from entries where day = $1 group by account', [day]);
  const ledger = {
    lines: [] as string[],
    post(line: string) {
      this.lines.push(line);
    },
  };
  for (const r of rows) ledger.post(`${r.account}\t${r.total}`);
  return ledger.lines.join('\n');
}
