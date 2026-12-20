import { ledger } from '@acme/ledger-client';

interface Adjustment {
  ticket: string;
  accountId: string;
  amountCents: number;
  currency: string;
}

function adjustmentBody(a: Adjustment) {
  return {
    type: 'manual_adjustment',
    account: a.accountId,
    amountCents: a.amountCents,
    currency: a.currency,
    reference: a.ticket,
    idempotencyKey: `adjustment:${a.ticket}`,
  };
}

export async function applyAdjustment(a: Adjustment) {
  return ledger.post('/adjustments', adjustmentBody(a));
}
