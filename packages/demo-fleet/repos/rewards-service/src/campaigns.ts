import { postRewardCredit } from './credit';

export async function payCampaignBonus(campaignId: string, userAccountId: string, amountCents: number) {
  return postRewardCredit({
    type: 'reward',
    account: userAccountId,
    amountCents,
    currency: 'USD',
    reference: `campaign:${campaignId}:${userAccountId}`,
  });
}
