// The setups of the Path of Building (PoB) trial (decision 10 of docs/phases/04.6-brief.md). They come from the sample guides and the pinned data.

import { buildCampaign, loadCampaignSources } from "../campaign/campaign.js";
import { endOfAct } from "../campaign/state.js";
import { SAMPLES } from "../guide/samples.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { INPUT_VERSION, type SetupInput } from "./format.js";

export interface WeaponBase {
  name: string;
  item_class: string;
  release_state: string;
  drop_level: number;
  properties: {
    attack_time?: number | null;
    critical_strike_chance?: number | null;
    physical_damage_min?: number | null;
    physical_damage_max?: number | null;
  };
}

export const readBaseItems = (set: LoadedSnapshotSet): Readonly<Record<string, WeaponBase>> =>
  readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, WeaponBase>;

const averageDamage = ({ properties: p }: WeaponBase): number => ((p.physical_damage_min ?? 0) + (p.physical_damage_max ?? 0)) / 2;

/** The released base with physical damage and the highest item level that is not above the area level. A tie: the higher average damage. */
export function trialWeapon(items: Readonly<Record<string, WeaponBase>>, itemClass: string, areaLevel: number): string {
  const [best] = Object.entries(items)
    .filter(([, item]) => item.item_class === itemClass && item.release_state === "released" && item.drop_level <= areaLevel && averageDamage(item) > 0)
    .sort(([, one], [, other]) => other.drop_level - one.drop_level || averageDamage(other) - averageDamage(one));
  if (best === undefined) throw new Error(`No ${itemClass} is available at area level ${areaLevel}.`);
  return best[0];
}

export interface TrialRun {
  /** For example "cyclone/2/SkillGemCyclone+SupportGemMomentum". */
  id: string;
  act: number;
  input: SetupInput;
}

const shortId = (id: string): string => id.slice(id.lastIndexOf("/") + 1);

/** For each skill: no support, each support alone, and each pair of the two sockets. */
export function trialRuns(set: LoadedSnapshotSet): TrialRun[] {
  const campaign = buildCampaign(loadCampaignSources(set));
  const items = readBaseItems(set);
  return SAMPLES.flatMap((sample) =>
    sample.acts.flatMap(({ act, skills }) => {
      const state = endOfAct(campaign, act);
      const gemLevel = state.gemLevels.skill.level;
      if (gemLevel === null) throw new Error(`Act ${act} has no skill gem level.`);
      return skills.flatMap(({ id, supports: [first, second] }) => {
        const pairs = first.flatMap((one) => second.map((other) => [one, other]));
        return [[], ...[...first, ...second].map((one) => [one]), ...pairs].map(
          (supports): TrialRun => ({
            id: `${sample.id}/${act}/${[id, ...supports].map(shortId).join("+")}`,
            act,
            input: {
              version: INPUT_VERSION,
              characterClass: sample.characterClass,
              characterLevel: state.areaLevel,
              skill: { id, gemLevel, supports },
              weapon: sample.weapon === null ? null : trialWeapon(items, sample.weapon, state.areaLevel),
              modifierLines: state.rewards.flatMap((reward) => (reward.kind === "fixed" ? reward.lines : [])),
              resistancePenalty: state.resistancePenalty,
              enemy: { type: "None", level: state.areaLevel },
            },
          }),
        );
      });
    }),
  );
}
