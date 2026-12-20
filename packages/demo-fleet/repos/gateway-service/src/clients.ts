import { LedgerClient } from '@acme/ledger-client';
import axios from 'axios';

export const ledgerApi = new LedgerClient({ service: 'gateway-service', baseUrl: process.env.LEDGER_URL });
export const psp = axios.create({ baseURL: process.env.PSP_URL, timeout: 5_000 });
