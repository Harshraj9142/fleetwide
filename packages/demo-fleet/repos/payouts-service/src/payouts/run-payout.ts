import { ledger } from '@acme/ledger-client';
import { withIdempotency } from '../lib/idempotency';

export interface Payout {
  id: string;
  merchantAccountId: string;
  amountCents: number;
  currency: string;
}

export async function runPayout(payout: Payout) {
  return ledger.post('/payouts', {
    ...withIdempotency(`payout:${payout.id}`),
    account: payout.merchantAccountId,
    amountCents: -payout.amountCents,
    currency: payout.currency,
    reference: payout.id,
  });
}
