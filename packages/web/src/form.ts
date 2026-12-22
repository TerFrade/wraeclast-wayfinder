import { INTENT_SCHEMA_VERSION, type BuildIntent, type WeightLevel } from "../../data/src/intent/schema.js";

export type SkillSelection = { recordId: string; snapshotId: string };

export interface BuildChoices {
  acquisitionMode: BuildIntent["acquisitionMode"];
  /** The skill name. The record that the player selected is in mainSkillSelection. */
  mainSkill: string;
  mainSkillSelection?: SkillSelection | undefined;
  characterClass: string;
  ascendancy: string;
  inferredCharacter: { characterClass: boolean; ascendancy: boolean };
  additionalSkills: { name: string; mode: "required" | "interested"; selection?: SkillSelection }[];
  weapon: string;
  offHand: string;
  preferences: { mechanic: string; weight: WeightLevel; source?: "manual" | "skill" }[];
}

/** The menu entry for an open choice. The choices hold an empty text for it. */
export const ENGINE_CHOICE = "Let the engine decide";

export const initialChoices: BuildChoices = {
  acquisitionMode: "ssf",
  mainSkill: "",
  characterClass: "",
  ascendancy: "",
  inferredCharacter: { characterClass: false, ascendancy: false },
  additionalSkills: [],
  weapon: "",
  offHand: "",
  preferences: [],
};

export function ascendancyOptions(
  className: string,
  ascendancies: readonly { name: string; className: string | null }[],
) {
  const matching = ascendancies
    .filter((item) => className !== "" && item.className === className)
    .map((item) => item.name);
  const others = ascendancies
    .filter((item) => className === "" || item.className !== className)
    .map((item) => item.name);
  return {
    options: [ENGINE_CHOICE, ...matching, ...others],
    dividerBefore: matching.length > 0 ? others[0] : undefined,
  };
}

function requiredChoice(name: string) {
  const requestedName = name.trim();
  return requestedName === ""
    ? { mode: "engine_select" as const, requestedName: null }
    : { mode: "must_use" as const, requestedName };
}

export function toBuildIntent(choices: BuildChoices): BuildIntent {
  const offHand = requiredChoice(choices.offHand);
  const mainSkill = requiredChoice(choices.mainSkill);
  return {
    schemaVersion: INTENT_SCHEMA_VERSION,
    acquisitionMode: choices.acquisitionMode,
    character: { class: requiredChoice(choices.characterClass), ascendancy: requiredChoice(choices.ascendancy) },
    weapon: requiredChoice(choices.weapon),
    ...(offHand.mode === "must_use" ? { offHand } : {}),
    unarmed: { mode: "engine_select" },
    target: {
      mainSkill: {
        ...mainSkill,
        ...(mainSkill.mode === "must_use" && choices.mainSkillSelection !== undefined
          ? { selection: choices.mainSkillSelection }
          : {}),
      },
    },
    requiredSkills: choices.additionalSkills
      .filter((skill) => skill.mode === "required")
      .map((skill) => ({
        requestedName: skill.name.trim(),
        ...(skill.selection === undefined ? {} : { selection: skill.selection }),
      })),
    inspirationSkills: choices.additionalSkills
      .filter((skill) => skill.mode === "interested")
      .map((skill) => ({
        requestedName: skill.name.trim(),
        ...(skill.selection === undefined ? {} : { selection: skill.selection }),
      })),
    hardRequirements: [],
    exclusions: [],
    preferences: choices.preferences.map(({ mechanic, weight }) => ({ mechanic: mechanic.trim(), weight })),
    playstyle: {
      manualCombatActionLimit: null,
      preferSimpleRotation: false,
      clearFocus: "medium",
      bossFocus: "medium",
      defensivePreference: "balanced",
    },
    campaign: { scope: "start_to_endgame", generateMilestones: false, allowTemporaryBridgeSetup: false },
    playerDescription: "",
  };
}
