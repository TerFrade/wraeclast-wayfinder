// Makes the finished texts of the campaign rewards for the page.
import type { Campaign, Reward } from "./campaign.js";
import type { CampaignPage, CampaignPageAct, CampaignPageReward } from "./page-schema.js";
import { CAMPAIGN_LIST, type CampaignList, type Place } from "./rewards.js";
import { endOfAct, type EndOfActState } from "./state.js";

const list = new Intl.ListFormat("en-GB");

const placeText = ({ areaName, detail, source }: Place): string => `${areaName}${detail === undefined ? "" : `, ${detail}`}${source === undefined ? "" : ` (${source})`}`;
const placesText = (places: readonly Place[]): string => places.map(placeText).join(" or ") + (places.length > 1 ? ". The sources do not agree." : "");

const rewardTexts = (reward: Reward): CampaignPageReward => ({
  name: reward.name,
  place: placesText(reward.places),
  effects: reward.kind === "fixed" ? [...reward.lines] : [],
  options: reward.kind === "fixed" ? [] : reward.options.map(({ name, lines }) => ({ name, effects: [...lines] })),
});

const signed = (value: number, unit = ""): string => `${value > 0 ? "+" : ""}${value}${unit}`;
const bonusText = (flat: number, increased: number): string =>
  [...(flat === 0 ? [] : [signed(flat)]), ...(increased === 0 ? [] : [`${increased}% increased`])].join(" and ") || "No bonus";

function totalRows({ totals, passivePoints, ascendancyPoints, resistancePenalty }: EndOfActState, penalties: readonly number[]): CampaignPageAct["totals"] {
  /** The value that the player sees without gear: the rewards and the penalty together. */
  const resistance = (rewards: number): string => `${signed(rewards + resistancePenalty, "%")} (rewards ${signed(rewards, "%")}, penalty ${resistancePenalty}%)`;
  return [
    { name: "Passive points", text: `${passivePoints.campaign} from the campaign, plus 1 for each level after level 1` },
    { name: "Ascendancy points", text: `${ascendancyPoints} from the campaign` },
    { name: "Spirit", text: signed(totals.spirit) },
    { name: "Fire Resistance", text: resistance(totals.fireResistance) },
    { name: "Cold Resistance", text: resistance(totals.coldResistance) },
    { name: "Lightning Resistance", text: resistance(totals.lightningResistance) },
    { name: "Resistance penalty", text: `${resistancePenalty}% to Fire, Cold and Lightning Resistance. It grows when you enter each new act: ${penalties.map((penalty) => `${penalty}%`).join(", ")}.` },
    { name: "Maximum Life", text: bonusText(totals.flatLife, totals.increasedLife) },
    { name: "Maximum Mana", text: bonusText(0, totals.increasedMana) },
  ];
}

export function campaignPage(campaign: Campaign, { patch, community, readOn }: CampaignList = CAMPAIGN_LIST): CampaignPage {
  return {
    acts: campaign.acts.map(({ act, rewards, pointSources }) => ({
      act,
      rewards: rewards.map(rewardTexts),
      passivePoints: pointSources.map(({ name, place, points }) => ({ name, place: place === null ? "After the end of the campaign" : placeText(place), points: `${points} points` })),
      totals: totalRows(endOfAct(campaign, act), campaign.acts.map(({ resistancePenalty }) => resistancePenalty)),
    })),
    facts: {
      gameData: `The names of the rewards, the options and the areas, and the values of the fixed rewards, come from the game data of patch ${patch} (RePoE). The values of the options come from the official passive tree, which also has the same reward names and the same values for the fixed rewards, but no names for the options or the areas.`,
      community: community.map(({ facts, sources, readOn: ownDate }) => ({ name: facts, text: `${list.format(sources.map(({ name }) => name))}${ownDate === undefined ? "" : `, read on ${ownDate}`}` })),
      readOn,
    },
  };
}
