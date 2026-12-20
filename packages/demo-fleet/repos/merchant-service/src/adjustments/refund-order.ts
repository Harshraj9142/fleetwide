import { ledger } from '@acme/ledger-client';
import { db } from '../db';
import { logger } from '../logger';

export interface OrderRefund {
  orderId: string;
  amountCents: number;
  reason: string;
  requestedBy: string;
}

export async function refundOrder(req: OrderRefund) {
  const order = await db.orders.findById(req.orderId);
  if (!order) throw new Error(`ORDER_NOT_FOUND: ${req.orderId}`);

  const refundable = order.paidCents - order.refundedCents;
  if (req.amountCents <= 0 || req.amountCents > refundable) {
    throw new Error(`AMOUNT_OUT_OF_RANGE: ${req.orderId}`);
  }

  const adjustment = await db.adjustments.insert({
    orderId: order.id,
    amountCents: req.amountCents,
    reason: req.reason,
    requestedBy: req.requestedBy,
    status: 'pending',
  });

  const entry = await ledger.post('/refunds', {
    type: 'merchant_refund',
    account: order.merchantAccountId,
    amountCents: -req.amountCents,
    currency: order.currency,
    reference: adjustment.id,
    idempotencyKey: `adjustment:${adjustment.id}`,
  });

  await db.adjustments.update(adjustment.id, { status: 'posted', ledgerEntryId: entry.id });
  logger.info({ adjustmentId: adjustment.id, entryId: entry.id }, 'merchant refund posted');
  return { ...adjustment, status: 'posted', ledgerEntryId: entry.id };
}
