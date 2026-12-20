import { ledger } from '@acme/ledger-client';
import { db } from '../db';
import { logger } from '../logger';
import { RefundError } from './errors';

export interface RefundRequest {
  paymentId: string;
  amountCents: number;
  reason: string;
  requestedBy: string;
}

export async function issueRefund(req: RefundRequest) {
  const payment = await db.payments.findById(req.paymentId);
  if (!payment) throw new RefundError('PAYMENT_NOT_FOUND', req.paymentId);

  const refundable = payment.capturedCents - payment.refundedCents;
  if (req.amountCents <= 0 || req.amountCents > refundable) {
    throw new RefundError('AMOUNT_OUT_OF_RANGE', req.paymentId);
  }

  const refund = await db.refunds.insert({
    paymentId: payment.id,
    amountCents: req.amountCents,
    reason: req.reason,
    requestedBy: req.requestedBy,
    status: 'pending',
  });

  // The ledger client retries on timeout (3 attempts, exponential backoff).
  const entry = await ledger.post('/refunds', {
    type: 'refund',
    account: payment.merchantAccountId,
    amountCents: -req.amountCents,
    currency: payment.currency,
    reference: refund.id,
    // Without a key, a retried request posts the refund twice (INC-2291).
    idempotencyKey: `refund:${refund.id}`,
  });

  await db.refunds.update(refund.id, { status: 'posted', ledgerEntryId: entry.id });
  logger.info({ refundId: refund.id, entryId: entry.id }, 'refund posted to ledger');
  return { ...refund, status: 'posted', ledgerEntryId: entry.id };
}
