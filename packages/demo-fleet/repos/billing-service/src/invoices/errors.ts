export class BillingError extends Error {
  constructor(public readonly code: string, public readonly invoiceId: string) {
    super(`${code}: ${invoiceId}`);
  }
}
