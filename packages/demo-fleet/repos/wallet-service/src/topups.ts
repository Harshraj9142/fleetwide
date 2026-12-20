import { createLedgerClient } from '@acme/ledger-client';
import { wallets } from './wallets';

const client = createLedgerClient({ service: 'wallet-service', timeoutMs: 2_000, retries: 3 });

export async function topUp(walletId: string, amountCents: number, sourceRef: string) {
  const wallet = await wallets.findById(walletId);
  const transfer = await client.post('/transfers', {
    type: 'topup',
    from: wallet.fundingAccountId,
    to: wallet.accountId,
    amountCents,
    currency: wallet.currency,
    reference: sourceRef,
  });
  await wallets.update(walletId, { balanceCents: wallet.balanceCents + amountCents, lastTransferId: transfer.id });
  return transfer;
}
