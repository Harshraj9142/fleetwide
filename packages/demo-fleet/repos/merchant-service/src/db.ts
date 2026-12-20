import { createRepository } from '@acme/db';

export const db = {
  orders: createRepository('merchant_orders'),
  adjustments: createRepository('adjustments'),
};
