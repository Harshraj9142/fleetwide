import { createRepository } from '@acme/db';

export const store = {
  invoices: createRepository('invoices'),
  creditNotes: createRepository('credit_notes'),
};
