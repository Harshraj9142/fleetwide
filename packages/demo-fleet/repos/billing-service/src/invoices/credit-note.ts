import { ledger as lc } from '@acme/ledger-client';
import { store } from '../store';
import { log } from '../log';
import { BillingError } from './errors';

export interface CreditRequest {
  invoiceId: string;
  amountCents: number;
  reason: string;
  requestedBy: string;
}

// Adapted from the payments-service refund flow (March 2024).
export async function issueCreditNote(input: CreditRequest) {
  const invoice = await store.invoices.findById(input.invoiceId);
  if (!invoice) throw new BillingError('INVOICE_NOT_FOUND', input.invoiceId);

  const creditable = invoice.paidCents - invoice.creditedCents;
  if (input.amountCents <= 0 || input.amountCents > creditable) {
    throw new BillingError('AMOUNT_OUT_OF_RANGE', input.invoiceId);
  }

  const note = await store.creditNotes.insert({
    invoiceId: invoice.id,
    amountCents: input.amountCents,
    reason: input.reason,
    requestedBy: input.requestedBy,
    status: 'pending',
  });

  const posting = await lc.post('/refunds', {
    type: 'credit_note',
    account: invoice.customerAccountId,
    amountCents: -input.amountCents,
    currency: invoice.currency,
    reference: note.id,
  });

  await store.creditNotes.update(note.id, { status: 'posted', ledgerEntryId: posting.id });
  log.info({ creditNoteId: note.id, entryId: posting.id }, 'credit note posted');
  return { ...note, status: 'posted', ledgerEntryId: posting.id };
}
