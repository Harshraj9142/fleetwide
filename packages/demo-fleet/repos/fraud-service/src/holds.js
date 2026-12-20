const { ledger } = require('@acme/ledger-client');

/** Freeze funds while a fraud review is open. */
async function placeHold(review) {
  return ledger.post('/holds', {
    type: 'hold',
    account: review.accountId,
    amountCents: review.amountCents,
    currency: review.currency,
    reference: review.id,
    idempotencyKey: `hold:${review.id}`,
  });
}

module.exports = { placeHold };
