export class RefundError extends Error {
  constructor(public readonly code: string, public readonly paymentId: string) {
    super(`${code}: ${paymentId}`);
  }
}
