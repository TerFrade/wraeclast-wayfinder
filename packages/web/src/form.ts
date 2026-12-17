import { INTENT_SCHEMA_VERSION, type BuildIntent, type WeightLevel } from "../../data/src/intent/schema.js";

export interface BuildChoices {
  acquisitionMode: BuildIntent["acquisitionMode"];
  mainSkill: string;
  weapon: string;
  offHand: string;
  preferences: { mechanic: string; weight: WeightLevel }[];
}

export const initialChoices: BuildChoices = {
  acquisitionMode: "ssf",
  mainSkill: "",
  weapon: "",
  offHand: "",
  preferences: [],
};

function requiredChoice(name: string) {
  const requestedName = name.trim();
  return requestedName === ""
    ? { mode: "engine_select" as const, requestedName: null }
    : { mode: "must_use" as const, requestedName };
}

export function toBuildIntent(choices: BuildChoices): BuildIntent {
  const noChoice = requiredChoice("");
  const offHand = requiredChoice(choices.offHand);
  return {
    schemaVersion: INTENT_SCHEMA_VERSION,
    acquisitionMode: choices.acquisitionMode,
    character: { class: noChoice, ascendancy: noChoice },
    weapon: requiredChoice(choices.weapon),
    ...(offHand.mode === "must_use" ? { offHand } : {}),
    unarmed: { mode: "engine_select" },
    target: { mainSkill: requiredChoice(choices.mainSkill) },
    inspirationSkills: [],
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
