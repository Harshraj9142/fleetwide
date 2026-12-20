/** Every ledger write must carry a stable key: the client retries on timeout. */
export function withIdempotency(key: string) {
  return { idempotencyKey: key };
}
