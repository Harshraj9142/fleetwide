import axios from 'axios';

export interface MerchantEvent {
  type: string;
  merchantId: string;
  payload: unknown;
}

export async function notifyMerchant(url: string, event: MerchantEvent) {
  await axios.post(url, event, { timeout: 3_000, headers: { 'x-acme-event': event.type } });
}
