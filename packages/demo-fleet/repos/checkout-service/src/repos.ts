import { createRepository } from '@acme/db';

export const orders = createRepository('orders');
export const reservations = createRepository('reservations');
