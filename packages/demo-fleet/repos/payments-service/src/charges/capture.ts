import { ledger } from '@acme/ledger-client';
import { db } from '../db';

export async function capturePayment(paymentId: string) {
  const payment = await db.payments.findById(paymentId);
  if (!payment || payment.status !== 'authorized') return null;

  const entry = await ledger.post('/charges', {
    type: 'capture',
    account: payment.merchantAccountId,
    amountCents: payment.authorizedCents,
    currency: payment.currency,
    reference: payment.id,
    idempotencyKey: `capture:${payment.id}`,
  });
  await db.payments.update(payment.id, { status: 'captured', capturedCents: payment.authorizedCents, ledgerEntryId: entry.id });
  return entry;
}
