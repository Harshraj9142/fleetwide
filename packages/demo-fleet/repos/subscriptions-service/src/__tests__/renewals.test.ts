import { ledger } from '@acme/ledger-client';
import { renew } from '../renewals';

jest.mock('@acme/ledger-client');

test('renews an active subscription', async () => {
  await ledger.post('/sandbox/reset', {});
  await renew('sub_1');
  expect(ledger.post).toHaveBeenCalledWith('/charges', expect.objectContaining({ type: 'subscription_renewal' }));
});
