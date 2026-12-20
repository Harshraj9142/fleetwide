import { createRepository } from '@acme/db';

export const db = {
  payments: createRepository('payments'),
  refunds: createRepository('refunds'),
};
