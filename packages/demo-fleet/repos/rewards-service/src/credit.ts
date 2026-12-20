import { ledger } from '@acme/ledger-client';
import type { LedgerEntryInput } from '@acme/ledger-client';

export async function postRewardCredit(entry: LedgerEntryInput) {
  return ledger.post('/credits', entry);
}
