import { ledger } from '@acme/ledger-client';

export interface Dispute {
  id: string;
  merchantAccountId: string;
  amountCents: number;
  currency: string;
}

export async function recordChargeback(dispute: Dispute) {
  const entry = {
    type: 'chargeback',
    account: dispute.merchantAccountId,
    amountCents: -dispute.amountCents,
    currency: dispute.currency,
    reference: dispute.id,
    idempotencyKey: `chargeback:${dispute.id}`,
  };
  return ledger.post('/chargebacks', entry);
}
