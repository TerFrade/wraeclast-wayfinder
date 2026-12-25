// The finished texts of the campaign rewards in the page data. page.ts makes them.
// This file does not import the campaign logic, so the page stays small.
import { z } from "zod";

const texts = z.array(z.string());
const row = z.strictObject({ name: z.string(), text: z.string() });

const campaignReward = z.strictObject({
  name: z.string(),
  place: z.string(),
  /** Empty for a choice. */
  effects: texts,
  /** Empty for a reward with fixed effects. */
  options: z.array(z.strictObject({ name: z.string(), effects: texts })),
});

const campaignAct = z.strictObject({
  act: z.number().int(),
  rewards: z.array(campaignReward),
  passivePoints: z.array(z.strictObject({ name: z.string(), place: z.string(), points: z.string() })),
  /** The totals at the end of the act. */
  totals: z.array(row),
});

export const campaignPageSchema = z.strictObject({
  acts: z.array(campaignAct).min(1),
  facts: z.strictObject({
    gameData: z.string(),
    /** The name of each group of facts, and its sources. */
    community: z.array(row),
    /** The date on which a person read the community sources. */
    readOn: z.string(),
  }),
});

export type CampaignPage = z.infer<typeof campaignPageSchema>;
export type CampaignPageAct = z.infer<typeof campaignAct>;
export type CampaignPageReward = z.infer<typeof campaignReward>;
