import { WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { resolveAdditionalOption, type SkillOption } from "./additional-skills.js";
import { alreadyAdditionalMessage, type Submission } from "./feedback.js";
import { ENGINE_CHOICE, initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import {
  duplicatePreferences,
  duplicateSkill,
  isKnownMechanic,
  mainSkillConflicts,
  mapChoices,
  mechanicKey,
  previewAllSkills,
  reconcileSkillChoices,
  ruleName,
  sameMechanic,
  sameSkill,
  type SkillMenus,
} from "./suggestions.js";

export interface PlannerState {
  choices: BuildChoices;
  submission: Submission;
  mechanicDraft: string;
  draftError: string;
  /** The open text of the "Never use" field. */
  neverDraft: string;
  neverError: string;
  skillDraft: string;
  skillError: string;
  mainSkillError: string;
  /** The open text of the main skill field. null when the player does not edit it. */
  mainSkillDraft: string | null;
  classNotice: string;
}

/** The part of the state that an action changes. */
export type Patch = Partial<PlannerState>;

/** The game data that the actions use. data is undefined until it is loaded. */
export interface PlannerData {
  data: PreviewData | undefined;
  menus: SkillMenus;
}

export const initialState: PlannerState = {
  choices: initialChoices,
  submission: { status: "initial" },
  mechanicDraft: "",
  draftError: "",
  neverDraft: "",
  neverError: "",
  skillDraft: "",
  skillError: "",
  mainSkillError: "",
  mainSkillDraft: null,
  classNotice: "",
};

/** A change makes the last preview old. Before the first preview there is nothing to update. */
const edited = (submission: Submission): Submission =>
  submission.status === "initial" ? submission : { status: "edited" };

/** Changes a choice that has no effect on the other choices. */
export function changeChoice<K extends "acquisitionMode" | "weapon" | "offHand" | "preferences" | "neverUse">(
  state: PlannerState,
  key: K,
  value: BuildChoices[K],
): Patch {
  return { choices: { ...state.choices, [key]: value }, submission: edited(state.submission) };
}

// Class, ascendancy and "Switch to" set "edited" also before the first preview. This is a known fault (C22).

/** An ascendancy of another class goes away. */
export function chooseClass({ choices }: PlannerState, selected: string, data: PreviewData | undefined): Patch {
  const characterClass = selected === ENGINE_CHOICE ? "" : selected;
  const current = data?.objects.ascendancies.find((item) => item.name === choices.ascendancy);
  const reset = current !== undefined && current.className !== characterClass;
  return {
    choices: {
      ...choices,
      characterClass,
      ascendancy: reset ? "" : choices.ascendancy,
      inferredCharacter: {
        characterClass: false,
        ascendancy: reset ? false : choices.inferredCharacter.ascendancy,
      },
    },
    classNotice: reset ? "Ascendancy cleared because the class choice changed." : "",
    submission: { status: "edited" },
  };
}

/** The class changes to the class of the ascendancy. */
export function chooseAscendancy({ choices }: PlannerState, selected: string, data: PreviewData | undefined): Patch {
  const ascendancy = selected === ENGINE_CHOICE ? "" : selected;
  const className = data?.objects.ascendancies.find((item) => item.name === ascendancy)?.className;
  return {
    choices: {
      ...choices,
      ascendancy,
      characterClass: className ?? choices.characterClass,
      inferredCharacter: {
        characterClass: className ? false : choices.inferredCharacter.characterClass,
        ascendancy: false,
      },
    },
    classNotice: "",
    submission: { status: "edited" },
  };
}

export function switchCharacter(
  { choices }: PlannerState,
  character: Pick<BuildChoices, "characterClass" | "ascendancy">,
): Patch {
  return {
    choices: { ...choices, ...character, inferredCharacter: { characterClass: false, ascendancy: false } },
    classNotice: `Switched to ${character.characterClass} / ${character.ascendancy}`,
    submission: { status: "edited" },
  };
}

/** Changes the selected skills, and the character and preferences that follow from them. */
function changeSkills(
  state: PlannerState,
  next: BuildChoices,
  { data, menus }: PlannerData,
  mainSkillChanged = false,
): Patch & { choices: BuildChoices } {
  const { choices, notice } =
    data === undefined
      ? { choices: next, notice: "" }
      : reconcileSkillChoices(next, data, menus.mainSkillIds, mainSkillChanged);
  return {
    choices,
    skillError: "",
    mainSkillError: "",
    submission: edited(state.submission),
    classNotice: notice,
  };
}

export function typeMainSkill(state: PlannerState, value: string): Patch {
  return { mainSkillDraft: value, submission: edited(state.submission) };
}

/**
 * A label or a plain name with one record selects that record. Another text stays a name without a selection.
 * A label that only the additional-skill menu has also selects its record, so that the mapper can say why it cannot be a main skill.
 */
export function mainSkillChoice(
  value: string,
  { main, additional }: Pick<SkillMenus, "main" | "additional">,
  snapshotId: string | undefined,
): Pick<BuildChoices, "mainSkill" | "mainSkillSelection"> {
  const key = value.trim().toLowerCase();
  const option =
    resolveAdditionalOption(value, main) ?? additional.find(({ label }) => label.toLowerCase() === key);
  return option === undefined || snapshotId === undefined
    ? { mainSkill: value, mainSkillSelection: undefined }
    : { mainSkill: option.skill.displayName, mainSkillSelection: { recordId: option.skill.id, snapshotId } };
}

/** The label of the record that a text means in this menu. Another text stays as it is. */
export const skillTextLabel = (value: string, entries: readonly SkillOption[]): string =>
  resolveAdditionalOption(value, entries)?.label ?? value.trim();

/** The player leaves the main skill field. Another action can have committed the text already. */
export const leaveMainSkill = (state: PlannerState, plannerData: PlannerData): Patch =>
  state.mainSkillDraft === null ? {} : commitMainSkill(state, state.mainSkillDraft, plannerData);

/** Ends the edit of the main skill field. The same skill as before changes nothing else. */
export function commitMainSkill(state: PlannerState, value: string, plannerData: PlannerData): Patch {
  const { choices } = state;
  const { data, menus } = plannerData;
  const chosen = mainSkillChoice(value, menus, data?.snapshotId);
  if (
    chosen.mainSkill === choices.mainSkill &&
    chosen.mainSkillSelection?.recordId === choices.mainSkillSelection?.recordId
  )
    return { mainSkillDraft: null };
  const conflict =
    data !== undefined &&
    mainSkillConflicts(chosen.mainSkill, choices, data, menus.mainSkillIds, chosen.mainSkillSelection);
  return {
    mainSkillDraft: null,
    ...changeSkills(state, { ...choices, ...chosen }, plannerData, !conflict),
    ...(conflict ? { mainSkillError: alreadyAdditionalMessage(skillTextLabel(value, menus.main)) } : {}),
  };
}

export const typeMechanic = (value: string): Patch => ({ mechanicDraft: value, draftError: "" });

/**
 * Adds a mechanic by hand or from the suggestions of the selected skills.
 * selectedKeys holds the mechanicKey of each selected preference, in the same order.
 */
export function addPreference(
  state: PlannerState,
  name: string,
  source: "manual" | "skill",
  selectedKeys: readonly string[][],
  data: PreviewData | undefined,
): Patch {
  const { preferences } = state.choices;
  const mechanic = name.trim();
  if (!mechanic) return { draftError: "Choose a mechanic first." };
  if (data === undefined) return {};
  const key = mechanicKey(mechanic, data);
  const never = state.choices.neverUse.find((item) => sameMechanic(mechanicKey(item, data), key));
  if (never !== undefined) return { draftError: `${never} is in “Never use”.` };
  const index = selectedKeys.findIndex((keys) => sameMechanic(keys, key));
  const added = { mechanicDraft: "", draftError: "" };
  if (index < 0)
    return {
      ...changeChoice(state, "preferences", [...preferences, { mechanic, weight: "medium", source }]),
      ...added,
    };
  // The player confirms a mechanic that came from a skill. It then stays when that skill goes away.
  if (source === "manual" && preferences[index]?.source === "skill")
    return {
      ...changeChoice(
        state,
        "preferences",
        preferences.map((preference, current) => (current === index ? { ...preference, source } : preference)),
      ),
      ...added,
    };
  return { draftError: "Already selected. Change its weight in the list below." };
}

/** "Must" is only for a mechanic that the engine can check. It makes the mechanic a manual choice, so that it stays when its skill goes away. */
export function setPreferenceWeight(
  state: PlannerState,
  index: number,
  value: string,
  data?: PreviewData,
): Patch {
  const mechanic = state.choices.preferences[index]?.mechanic;
  const weight = value === MUST ? MUST : WEIGHT_LEVELS.find((level) => level === value);
  if (weight === undefined || mechanic === undefined) return {};
  if (weight === MUST && (data === undefined || ruleName(mechanic, data) === null)) return {};
  return changeChoice(
    state,
    "preferences",
    state.choices.preferences.map((preference, current) =>
      current === index
        ? { ...preference, weight, ...(weight === MUST ? { source: "manual" as const } : {}) }
        : preference,
    ),
  );
}

export const removePreference = (state: PlannerState, index: number): Patch =>
  changeChoice(
    state,
    "preferences",
    state.choices.preferences.filter((_, current) => current !== index),
  );

export const typeNeverUse = (value: string): Patch => ({ neverDraft: value, neverError: "" });

/** The mechanics that are not the same mechanic as name. */
const withoutMechanic = <T>(items: readonly T[], nameOf: (item: T) => string, name: string, data: PreviewData): T[] => {
  const key = mechanicKey(name, data);
  return items.filter((item) => !sameMechanic(mechanicKey(nameOf(item), data), key));
};

/** True when the list has this mechanic, also with another name. */
export const hasMechanic = (names: readonly string[], name: string, data: PreviewData): boolean =>
  withoutMechanic(names, (item) => item, name, data).length < names.length;

export const CANNOT_BE_NEVER_USE =
  "This can’t be a “Never use”, because the engine can’t check it for each skill.";

/** Adds a mechanic to "Never use", or says why it cannot. */
export function addNeverUse(state: PlannerState, name: string, data: PreviewData | undefined): Patch {
  const { neverUse, preferences } = state.choices;
  if (!name.trim()) return { neverError: "Choose a mechanic first." };
  if (data === undefined) return {};
  const mechanic = ruleName(name, data);
  if (mechanic === null)
    return {
      neverError: isKnownMechanic(name, data)
        ? CANNOT_BE_NEVER_USE
        : `We couldn’t find the mechanic “${name.trim()}” in this snapshot. Choose one from the list.`,
    };
  if (hasMechanic(neverUse, mechanic, data)) return { neverError: `${mechanic} is already in “Never use”.` };
  const mechanics = preferences.map((preference) => preference.mechanic);
  if (hasMechanic(mechanics, mechanic, data)) return { neverError: `${mechanic} is in your preferences.` };
  return { ...changeChoice(state, "neverUse", [...neverUse, mechanic]), ...typeNeverUse("") };
}

/** Moves a mechanic from the preferences to "Never use". */
export function moveToNeverUse(state: PlannerState, name: string, data: PreviewData): Patch {
  const preferences = withoutMechanic(state.choices.preferences, ({ mechanic }) => mechanic, name, data);
  const mechanic = ruleName(name, data);
  if (mechanic === null || preferences.length === state.choices.preferences.length) return {};
  const neverUse = [...state.choices.neverUse, mechanic];
  return {
    choices: { ...state.choices, preferences, neverUse },
    submission: edited(state.submission),
    ...typeNeverUse(""),
  };
}

/** Moves a mechanic from "Never use" to the preferences, as a choice by hand. */
export function moveToPreferences(state: PlannerState, name: string, data: PreviewData): Patch {
  const neverUse = withoutMechanic(state.choices.neverUse, (item) => item, name, data);
  const mechanic = ruleName(name, data);
  if (mechanic === null || neverUse.length === state.choices.neverUse.length) return {};
  const preferences: BuildChoices["preferences"] = [
    ...state.choices.preferences,
    { mechanic, weight: "medium", source: "manual" },
  ];
  return {
    choices: { ...state.choices, preferences, neverUse },
    submission: edited(state.submission),
    ...typeMechanic(""),
  };
}

export const removeNeverUse = (state: PlannerState, mechanic: string): Patch => ({
  ...changeChoice(
    state,
    "neverUse",
    state.choices.neverUse.filter((item) => item !== mechanic),
  ),
  neverError: "",
});

export const typeSkill = (value: string): Patch => ({ skillDraft: value, skillError: "" });

/** Adds an additional skill, or says why it cannot. weaponChecks holds the weapon check of each menu label. */
export function addSkill(
  state: PlannerState,
  value: string,
  plannerData: PlannerData,
  weaponChecks: ReadonlyMap<string, { unavailable: boolean; reason: string | undefined }>,
): Patch {
  const { choices, mainSkillDraft } = state;
  const { data, menus } = plannerData;
  const weaponProblem = (option: SkillOption | undefined): Patch | undefined => {
    const check = option && weaponChecks.get(option.label);
    return check?.unavailable ? { skillError: check.reason ?? "Weapon compatibility needs checking." } : undefined;
  };
  const selected = resolveAdditionalOption(value, menus.additional);
  const typed = value.trim();
  if (
    !selected &&
    menus.additional.filter(({ skill }) => skill.displayName.toLowerCase() === typed.toLowerCase()).length > 1
  )
    return { skillError: "Choose a specific skill source from the list." };
  const problem = weaponProblem(selected);
  if (problem !== undefined) return problem;
  const name = selected?.skill.displayName ?? typed;
  if (!name) return { skillError: "Choose a skill first." };
  const next: BuildChoices["additionalSkills"][number] = {
    name,
    mode: "required",
    ...(selected !== undefined && data !== undefined
      ? { selection: { recordId: selected.skill.id, snapshotId: data.snapshotId } }
      : {}),
  };
  const additionalSkills = [...choices.additionalSkills, next];
  if (data !== undefined) {
    // The check uses the open text of the main skill field, because the player can commit it next.
    const { hard, inspiration } = mapChoices(
      {
        ...initialChoices,
        ...(mainSkillDraft === null
          ? { mainSkill: choices.mainSkill, mainSkillSelection: choices.mainSkillSelection }
          : mainSkillChoice(mainSkillDraft, menus, data.snapshotId)),
        additionalSkills,
      },
      data,
      menus.mainSkillIds,
    );
    const added = hard.requiredSkills.at(-1);
    if (added?.refused) return { skillError: added.reason ?? "Choose a different skill." };
    const recordId = added?.resolvedId ?? null;
    const mappedProblem =
      recordId === null ? undefined : weaponProblem(menus.additional.find(({ skill }) => skill.id === recordId));
    if (mappedProblem !== undefined) return mappedProblem;
    const others = [hard.mainSkill, ...hard.requiredSkills.slice(0, -1), ...inspiration.skills];
    if (added && others.some((item) => sameSkill(item, added)))
      return { skillError: `${menus.labels.get(recordId ?? "") ?? name} is already selected.`, skillDraft: "" };
  }
  return { ...changeSkills(state, { ...choices, additionalSkills }, plannerData), skillDraft: "" };
}

export function setSkillRole(state: PlannerState, index: number, value: string, plannerData: PlannerData): Patch {
  const mode: BuildChoices["additionalSkills"][number]["mode"] = value === "interested" ? "interested" : "required";
  const additionalSkills = state.choices.additionalSkills.map((item, current) =>
    current === index ? { ...item, mode } : item,
  );
  return changeSkills(state, { ...state.choices, additionalSkills }, plannerData);
}

export function removeSkill(state: PlannerState, index: number, plannerData: PlannerData): Patch {
  const additionalSkills = state.choices.additionalSkills.filter((_, current) => current !== index);
  return changeSkills(state, { ...state.choices, additionalSkills }, plannerData);
}

/** Commits the open main skill text and starts the preview, or stops at the first problem. focus is the ID of its field. */
export function startPreview(
  state: PlannerState,
  data: PreviewData,
  menus: SkillMenus,
): { patch: Patch; focus?: string } {
  const committed = leaveMainSkill(state, { data, menus });
  if (state.skillDraft.trim())
    return {
      patch: { ...committed, skillError: "Add this skill or clear the field before previewing." },
      focus: "additional-skill",
    };
  const choices = committed.choices ?? state.choices;
  const { hard, inspiration } = mapChoices(choices, data, menus.mainSkillIds);
  const repeated = duplicateSkill([hard.mainSkill, ...hard.requiredSkills, ...inspiration.skills]);
  if (repeated !== undefined)
    return {
      patch: {
        ...committed,
        skillError: `${menus.labels.get(repeated.resolvedId ?? "") ?? repeated.requestedName} is selected more than once. Remove or change the duplicate.`,
      },
      focus: "additional-skill",
    };
  if (state.mechanicDraft.trim())
    return {
      patch: { ...committed, draftError: "Add this mechanic or clear the field before previewing." },
      focus: "mechanic-draft",
    };
  if (state.neverDraft.trim())
    return {
      patch: { ...committed, neverError: "Add this mechanic or clear the field before previewing." },
      focus: "never-use-draft",
    };
  const mechanics = choices.preferences.map((preference) => preference.mechanic);
  const [duplicate] = duplicatePreferences(mechanics, data).keys();
  if (duplicate !== undefined) return { patch: committed, focus: `preference-${duplicate}-weight` };
  const result = previewAllSkills(toBuildIntent(choices), data);
  return {
    patch: {
      ...committed,
      submission: result.ok ? { status: "ready", result } : { status: "invalid", errors: result.errors },
    },
  };
}
