import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkEquipmentPair, OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills } from "../../data/src/preview/browser.js";
import { toBuildIntent, type BuildChoices } from "./form.js";
import { blockingMessages, type PreviewResult } from "./preview.js";

type WeaponChoice = Pick<PreviewData["objects"]["weaponTypes"][number], "name" | "id" | "keywordId">;

export function offHandUnavailable(weapon: string, types: readonly WeaponChoice[]): boolean {
  const name = weapon.trim().toLowerCase();
  if (name === "") return false;
  const matches = types.filter((type) =>
    [type.name, type.id, type.keywordId].some((value) => value?.toLowerCase() === name),
  );
  const [main] = matches;
  return (
    matches.length === 1 &&
    main !== undefined &&
    [...types.map((type) => type.id), ...OFF_HAND_ITEM_IDS].every(
      (offHand) => checkEquipmentPair(main.id, offHand).state === "conflict",
    )
  );
}

/** D-023. The page shows this text at the bottom in every state. */
export const GGG_NOTICE = "This product isn't affiliated with or endorsed by Grinding Gear Games in any way.";

export interface LiveBlockers {
  blocked: boolean;
  /** The main skill needs a source. The main skill field shows this question. */
  sourceNeeded: boolean;
  /** The first other blocker. The page shows it above the form. */
  notice?: string | undefined;
}

/** What stops the preview now. While the player edits the main skill, its last value does not count. */
export function liveBlockers(choices: BuildChoices, data: PreviewData, editingMainSkill: boolean): LiveBlockers {
  const check = (value: BuildChoices) => {
    const result = previewSkills(toBuildIntent(value), data);
    return {
      messages: result.ok ? blockingMessages(result) : [],
      sourceNeeded: result.ok && result.mapped.hard.mainSkill.status === "ambiguous",
    };
  };
  const open = { ...choices, mainSkill: "" };
  const { messages, sourceNeeded } = check(editingMainSkill ? open : choices);
  return { blocked: messages.length > 0, sourceNeeded, notice: (sourceNeeded ? check(open).messages : messages)[0] };
}

/** The ID of the visible text that says why the preview button is disabled. undefined means that the button is enabled. */
export function disabledReasonId(state: {
  ready: boolean;
  characterConflict: boolean;
  equipmentConflictField: string | undefined;
  live: LiveBlockers;
}): string | undefined {
  if (!state.ready) return "preview-status";
  if (state.characterConflict) return "character-conflict";
  if (state.equipmentConflictField !== undefined) return `${state.equipmentConflictField}-message`;
  if (!state.live.blocked) return undefined;
  return state.live.notice === undefined ? "mainSkill-message" : "live-conflict";
}

export const chooseSourceMessage = (name: string): string =>
  `“${name}” has more than one source. Choose one from the list.`;

export function mainSkillIssue(
  { mapped, ranking }: PreviewResult,
  weaponRequirements?: ReadonlyMap<string, string>,
): string | undefined {
  const choice = mapped.hard.mainSkill;
  if (ranking.lockedProblem !== null) {
    if (choice.status === "ambiguous") return chooseSourceMessage(choice.requestedName ?? "");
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
