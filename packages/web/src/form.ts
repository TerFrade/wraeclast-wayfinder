import { INTENT_SCHEMA_VERSION, type BuildIntent, type MainDefence, type SecondDefence, type WeightLevel } from "../../data/src/intent/schema.js";

/** "must" exists only on the page. The build intent keeps such a mechanic in hardRequirements, without a weight. */
export const MUST = "must";
export type PreferenceLevel = WeightLevel | typeof MUST;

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
  preferences: { mechanic: string; weight: PreferenceLevel; source?: "manual" | "skill" }[];
  /** The mechanics that no suggested or required skill can have. A mechanic is never also in preferences. */
  neverUse: string[];
  /** null: the engine decides. */
  mainDefence: MainDefence | null;
  /** null: no second defence. It is never the same as mainDefence. */
  secondDefence: SecondDefence | null;
  /** The locked notables and keystones of the passive tree. The ID is that of the node itself ("contentId"), so a change of the class keeps the lock. The name is for a tree without the node. */
  locks: { id: number; name: string }[];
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
  neverUse: [],
  mainDefence: null,
  secondDefence: null,
  locks: [],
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

/** The place of a preference in the build intent, for a problem that the intent reports. */
export function preferencePath(preferences: BuildChoices["preferences"], index: number): string {
  const isMust = preferences[index]?.weight === MUST;
  const place = preferences.slice(0, index).filter(({ weight }) => (weight === MUST) === isMust).length;
  return isMust ? `hardRequirements[${place}].requestedMechanic` : `preferences[${place}].mechanic`;
}

/** The two firm rules look at skills only. */
const skillRule = (mechanic: string) => ({
  requestedMechanic: mechanic.trim(),
  scope: ["skills" as const],
  semanticMatchRequired: false,
});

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
    hardRequirements: choices.preferences
      .filter(({ weight }) => weight === MUST)
      .map(({ mechanic }) => skillRule(mechanic)),
    exclusions: choices.neverUse.map(skillRule),
    preferences: choices.preferences.flatMap(({ mechanic, weight }) =>
      weight === MUST ? [] : [{ mechanic: mechanic.trim(), weight }],
    ),
    defences: { main: choices.mainDefence, second: choices.secondDefence },
    lockedPassives: choices.locks.map(({ id }) => id),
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
