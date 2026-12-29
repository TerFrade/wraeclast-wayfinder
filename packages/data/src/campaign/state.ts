// The permanent state of a character in the campaign: the rewards, the open choices, the totals and the passive points.
// null always means "not known". A function throws for an input that is not valid.
import type { SkillObject } from "../objects/schemas.js";
import type { Campaign, CampaignAct, Reward } from "./campaign.js";
import { gemLevelState, highestGemLevel, type GemKind, type HighestGemLevel } from "./levels.js";
import { EFFECTS, type ChoiceReward, type Effect, type Effects, type PointSource } from "./rewards.js";

export const MAX_LEVEL = 100;

export interface CharacterInput {
  /** The current level. Not given: not known. */
  level?: number;
  /** The hashes of the selected options. */
  options?: readonly number[];
}

export interface CharacterState {
  /** The rewards that the player took. */
  rewards: readonly Reward[];
  /** The choices with no selected option. The totals do not include them. */
  openChoices: readonly ChoiceReward[];
  totals: Readonly<Record<Effect, number>>;
  passivePoints: {
    /** Each one is one more passive point, which the player can also use as a weapon set point. The total includes them (D-022). */
    campaign: number;
    level: number | null;
    total: number | null;
  };
  /** The points from the trials of the campaign (COMMUNITY EVIDENCE). The points of the endgame are not here. */
  ascendancyPoints: number;
}

/** The player took each permanent reward of this act and of the acts before it. */
export interface EndOfActState extends CharacterState {
  act: number;
  areaLevel: number;
  resistancePenalty: number;
  gemLevels: Readonly<Record<GemKind, HighestGemLevel>>;
}

export interface PlanStart {
  /** The acts of the plan. The first one is the current act. */
  acts: readonly number[];
  /** The rewards of the acts before the current act. */
  state: CharacterState;
  /** The rewards of the current act. The state does not include them. */
  notKnownIfTaken: { rewards: readonly Reward[]; pointSources: readonly PointSource[] };
}

export function effectTotals(effects: readonly Effects[]): Record<Effect, number> {
  return Object.fromEntries(EFFECTS.map((key) => [key, effects.reduce((sum, one) => sum + (one[key] ?? 0), 0)])) as Record<Effect, number>;
}

function actIndex({ acts }: Campaign, act: number): number {
  const index = acts.findIndex((one) => one.act === act);
  if (index < 0) throw new Error(`Act ${act} is not an act of the campaign.`);
  return index;
}

function levelPoints(level: number | undefined): number | null {
  if (level === undefined) return null;
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) throw new Error(`The level ${level} is not a whole number from 1 to ${MAX_LEVEL}.`);
  return level - 1;
}

/** The state after the completed acts. */
function characterState(campaign: Campaign, completed: readonly CampaignAct[], { level, options = [] }: CharacterInput): CharacterState {
  const rewards = completed.flatMap((one) => one.rewards);
  const selected = new Map<number, Effects>();
  for (const hash of new Set(options)) {
    const isOwner = (reward: Reward): reward is ChoiceReward => reward.kind === "choice" && reward.options.some((option) => option.hash === hash);
    const reward = campaign.acts.flatMap((one) => one.rewards).find(isOwner);
    if (reward === undefined) throw new Error(`No campaign reward has the option ${hash}.`);
    const { name, effects } = reward.options.find((option) => option.hash === hash)!;
    if (!rewards.includes(reward)) throw new Error(`The option ${name} is for a reward of Act ${reward.act}. The player did not complete this act.`);
    if (selected.has(reward.hash)) throw new Error(`The choice ${reward.name} has more than one selected option.`);
    selected.set(reward.hash, effects);
  }
  const sum = (sources: readonly { points: number }[]): number => sources.reduce((total, source) => total + source.points, 0);
  const points = sum(completed.flatMap((one) => one.pointSources));
  const fromLevel = levelPoints(level);
  return {
    rewards,
    openChoices: rewards.filter((reward): reward is ChoiceReward => reward.kind === "choice" && !selected.has(reward.hash)),
    totals: effectTotals([...rewards.flatMap((reward) => (reward.kind === "fixed" ? [reward.effects] : [])), ...selected.values()]),
    passivePoints: { campaign: points, level: fromLevel, total: fromLevel === null ? null : points + fromLevel },
    ascendancyPoints: sum(completed.flatMap((one) => one.ascendancyPointSources)),
  };
}

export function endOfAct(campaign: Campaign, act: number, input: CharacterInput = {}): EndOfActState {
  const index = actIndex(campaign, act);
  const { areaLevel, resistancePenalty } = campaign.acts[index]!;
  const highest = (kind: GemKind): HighestGemLevel => highestGemLevel(campaign.gemLevels[kind], areaLevel);
  return {
    act,
    areaLevel,
    resistancePenalty,
    gemLevels: { skill: highest("skill"), support: highest("support"), spirit: highest("spirit") },
    ...characterState(campaign, campaign.acts.slice(0, index + 1), input),
  };
}

/** The start of the plan from the current act. Not given: the plan starts at the first act. */
export function startOfPlan(campaign: Campaign, { act, ...input }: CharacterInput & { act?: number } = {}): PlanStart {
  const index = act === undefined ? 0 : actIndex(campaign, act);
  const { rewards, pointSources } = campaign.acts[index]!;
  return {
    acts: campaign.acts.slice(index).map((one) => one.act),
    state: characterState(campaign, campaign.acts.slice(0, index), input),
    notKnownIfTaken: { rewards, pointSources },
  };
}

export interface TemporarySkillAnswer {
  /** "not given": the engine selects a temporary skill later (D-021). */
  state: "accepted" | "refused" | "not known" | "not given";
  reason: string;
}

/** Says if the engine can use the temporary skill as the main skill in this act. It does not check the weapon or the "Never use" rules. */
export function temporarySkillAnswer(
  campaign: Campaign,
  skills: readonly Pick<SkillObject, "id" | "displayName" | "craftingLevel">[],
  { act, targetId, temporaryId }: { act: number; targetId: string; temporaryId?: string },
): TemporarySkillAnswer {
  const { areaLevel } = campaign.acts[actIndex(campaign, act)]!;
  const find = (id: string): (typeof skills)[number] => {
    const skill = skills.find((one) => one.id === id);
    if (skill === undefined) throw new Error(`No skill has the ID "${id}".`);
    return skill;
  };
  const available = ({ craftingLevel }: (typeof skills)[number]): ReturnType<typeof gemLevelState> => gemLevelState(campaign.gemLevels.skill, craftingLevel, areaLevel);
  const target = find(targetId);
  if (temporaryId === undefined) return { state: "not given", reason: "The player selected no temporary skill." };
  const temporary = find(temporaryId);
  if (temporary.id === target.id) return { state: "refused", reason: `${target.displayName} is the target main skill.` };
  const targetState = available(target);
  if (targetState === "yes") return { state: "refused", reason: `${target.displayName} is available.` };
  const temporaryState = available(temporary);
  if (temporaryState === "no") return { state: "refused", reason: `${temporary.displayName} is not available in Act ${act}.` };
  for (const [skill, state] of [[target, targetState], [temporary, temporaryState]] as const) {
    if (state === "not known") return { state, reason: `The data does not show if ${skill.displayName} is available in Act ${act}.` };
  }
  return { state: "accepted", reason: `${target.displayName} is not available in Act ${act}.` };
}
