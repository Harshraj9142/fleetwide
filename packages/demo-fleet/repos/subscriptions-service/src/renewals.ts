import * as Ledger from '@acme/ledger-client';
import { subscriptions } from './repo';

interface Period {
  start: string;
  end: string;
}

function nextPeriod(current: Period): Period {
  const start = new Date(current.end);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function renew(subscriptionId: string) {
  const sub = await subscriptions.get(subscriptionId);
  if (sub.status !== 'active') return;

  const period = nextPeriod(sub.currentPeriod);
  await Ledger.ledger.post('/charges', {
    type: 'subscription_renewal',
    account: sub.customerAccountId,
    amountCents: sub.planPriceCents,
    currency: sub.currency,
    reference: `${sub.id}:${period.start}`,
  });
  await subscriptions.update(sub.id, { currentPeriod: period });
}
