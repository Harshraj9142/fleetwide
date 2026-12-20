import { ledgerApi, psp } from './clients';

export async function settleBatch(batchId: string) {
  const { data: batch } = await psp.get(`/batches/${batchId}`);
  for (const line of batch.lines) {
    await ledgerApi.post('/settlements', {
      type: 'settlement',
      account: line.merchantAccountId,
      amountCents: line.netCents,
      currency: line.currency,
      reference: `${batchId}:${line.id}`,
    });
  }
  await psp.post(`/batches/${batchId}/ack`, { status: 'settled' });
}
