import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import type { PreviewResult } from "./preview.js";

type WeaponChoice = Pick<PreviewData["objects"]["weaponTypes"][number], "name" | "id" | "keywordId">;

export function offHandUnavailable(weapon: string, types: readonly WeaponChoice[]): boolean {
  const name = weapon.trim().toLowerCase();
  if (name === "") return false;
  const matches = types.filter((type) => [type.name, type.id, type.keywordId].some((value) => value?.toLowerCase() === name));
  const [main] = matches;
  return matches.length === 1 && main !== undefined
    && [...types.map((type) => type.id), ...OFF_HAND_ITEM_IDS].every((offHand) => checkEquipmentPair(main.id, offHand).state === "conflict");
}

export function mainSkillIssue({ mapped, ranking }: PreviewResult, weaponRequirements?: ReadonlyMap<string, string>): string | undefined {
  const choice = mapped.hard.mainSkill;
  if (ranking.lockedProblem !== null) {
    if (choice.status === "ambiguous") return `Several skills match “${choice.requestedName}”. Check the skill name and choose a more specific entry if one is available.`;
    return `We couldn’t find “${choice.requestedName}” in this snapshot. Choose a skill from the suggestions or check the spelling.`;
  }
  const locked = ranking.locked;
  if (locked?.weapon === "not-usable") {
    const requirement = locked.weaponSource === "gem-text" ? weaponRequirements?.get(locked.id) : undefined;
    return requirement === undefined
      ? `${locked.name} can’t be used with the selected equipment. Choose different equipment or change the Main Skill.`
      : `${locked.name} can’t be used with the selected equipment. Its weapon requirement is ${requirement}.`;
  }
  return locked?.warnings.find((warning) => warning.startsWith("CONFLICT:"));
}
