import { ledger } from '@acme/ledger-client';
import { orders, reservations } from '../repos';
import type { Cart, Customer } from '../types';

export async function placeOrder(cart: Cart, customer: Customer) {
  const reservation = await reservations.insert({ cartId: cart.id, items: cart.items });
  const order = await orders.insert({
    customerId: customer.id,
    cartId: cart.id,
    reservationId: reservation.id,
    totalCents: cart.totalCents,
    status: 'placed',
  });

  await ledger.post('/charges', {
    type: 'order',
    account: customer.accountId,
    amountCents: cart.totalCents,
    currency: cart.currency,
    reference: order.id,
  });

  return order;
}
