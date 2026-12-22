import { WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { resolveAdditionalOption, type SkillOption } from "./additional-skills.js";
import { alreadyAdditionalMessage, type Submission } from "./feedback.js";
import { ENGINE_CHOICE, initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import {
  duplicatePreferences,
  duplicateSkill,
  mainSkillConflicts,
  mapChoices,
  mechanicKey,
  previewAllSkills,
  reconcileSkillChoices,
  sameMechanic,
  sameSkill,
  type SkillMenus,
} from "./suggestions.js";

export interface PlannerState {
  choices: BuildChoices;
  submission: Submission;
  mechanicDraft: string;
  draftError: string;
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
export function changeChoice<K extends "acquisitionMode" | "weapon" | "offHand" | "preferences">(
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

/** A label or a plain name with one record selects that record. Another text stays a name without a selection. */
export function mainSkillChoice(
  value: string,
  entries: readonly SkillOption[],
  snapshotId: string | undefined,
): Pick<BuildChoices, "mainSkill" | "mainSkillSelection"> {
  const option = resolveAdditionalOption(value, entries);
  return option === undefined || snapshotId === undefined
    ? { mainSkill: value, mainSkillSelection: undefined }
    : { mainSkill: option.skill.displayName, mainSkillSelection: { recordId: option.skill.id, snapshotId } };
}

/** Ends the edit of the main skill field. The same skill as before changes nothing else. */
export function commitMainSkill(state: PlannerState, value: string, plannerData: PlannerData): Patch {
  const { choices } = state;
  const { data, menus } = plannerData;
  const chosen = mainSkillChoice(value, menus.main, data?.snapshotId);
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
    ...(conflict ? { mainSkillError: alreadyAdditionalMessage(value) } : {}),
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

export function setPreferenceWeight(state: PlannerState, index: number, value: string): Patch {
  const weight = WEIGHT_LEVELS.find((level) => level === value);
  if (weight === undefined) return {};
  return changeChoice(
    state,
    "preferences",
    state.choices.preferences.map((preference, current) =>
      current === index ? { ...preference, weight } : preference,
    ),
  );
}

export const removePreference = (state: PlannerState, index: number): Patch =>
  changeChoice(
    state,
    "preferences",
    state.choices.preferences.filter((_, current) => current !== index),
  );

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
          : mainSkillChoice(mainSkillDraft, menus.main, data.snapshotId)),
        additionalSkills,
      },
      data,
      menus.mainSkillIds,
    );
    const added = hard.requiredSkills.at(-1);
    const recordId = added?.resolvedId ?? null;
    const mappedProblem =
      recordId === null ? undefined : weaponProblem(menus.additional.find(({ skill }) => skill.id === recordId));
    if (mappedProblem !== undefined) return mappedProblem;
    const others = [hard.mainSkill, ...hard.requiredSkills.slice(0, -1), ...inspiration.skills];
    if (added && others.some((item) => sameSkill(item, added)))
      return { skillError: `${name} is already selected.`, skillDraft: "" };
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
  if (state.skillDraft.trim())
    return {
      patch: { skillError: "Add this skill or clear the field before previewing." },
      focus: "additional-skill",
    };
  const committed = state.mainSkillDraft === null ? {} : commitMainSkill(state, state.mainSkillDraft, { data, menus });
  const choices = committed.choices ?? state.choices;
  const { hard, inspiration } = mapChoices(choices, data, menus.mainSkillIds);
  const repeated = duplicateSkill([hard.mainSkill, ...hard.requiredSkills, ...inspiration.skills]);
  if (repeated !== undefined)
    return {
      patch: {
        ...committed,
        skillError: `${repeated.requestedName} is selected more than once. Remove or change the duplicate.`,
      },
      focus: "additional-skill",
    };
  if (state.mechanicDraft.trim())
    return {
      patch: { ...committed, draftError: "Add this mechanic or clear the field before previewing." },
      focus: "mechanic-draft",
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
