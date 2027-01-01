import { MAIN_DEFENCES, SECOND_DEFENCES, WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { additionalSkillRecords, resolveAdditionalOption, type SkillOption } from "./additional-skills.js";
import { alreadyAdditionalMessage, blockingMessages, type Submission } from "./feedback.js";
import { ENGINE_CHOICE, initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import { initialListFilters, previewSkillList, type GroupId, type ListFilters, type SourceFilter } from "./skill-list.js";
import {
  duplicatePreferences,
  duplicateSkill,
  isKnownMechanic,
  mainSkillConflicts,
  mapChoices,
  mechanicKey,
  reconcileSkillChoices,
  knownName,
  ruleName,
  sameMechanic,
  sameSkill,
  SUGGESTION_STEP,
  type SkillMenus,
} from "./suggestions.js";

/** The page shows the form (step 1), the skill list (step 2), the passive tree (step 3) or the sample guide, which is not a step. */
export type View = "form" | "list" | "tree" | "guide";

/** What the player selected in the sample guide. It stays while the page is open. */
export interface GuideState {
  /** null: the first sample. */
  sampleId: string | null;
  /** The act of the sample setup. */
  act: number;
  /** The act of the campaign rewards. It does not change the act of the sample setup. */
  rewardsAct: number;
  tab: "setup" | "rewards";
}

/** The answers that a switch of the passive tree shows or hides. */
export const TREE_GROUPS = ["works", "works sometimes", "possible"] as const;
export type TreeGroup = (typeof TREE_GROUPS)[number];

/** What the player changed in the skill list. It stays while the page is open. */
export interface ListState {
  /** The player opened the list. It starts closed, with only its title. */
  isOpen: boolean;
  filters: ListFilters;
  /** The groups that the player opened or closed. The other groups follow openAtStart. */
  open: Partial<Record<GroupId, boolean>>;
  /** The number of skills to show in a group, after "Show more". */
  limits: Partial<Record<GroupId, number>>;
  /** Why the last skill was not added. */
  error: string;
  /** The last skill that the player added here, for "Undo". */
  added: { id: string; label: string } | null;
}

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
  view: View;
  list: ListState;
  guide: GuideState;
  /** The groups that the passive tree does not mark. It stays while the page is open. */
  hiddenGroups: readonly TreeGroup[];
  /** The words of the menu "Show" that the player switched, by their ID. The other words follow the start of the menu. */
  treeWords: Readonly<Record<string, boolean>>;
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
  view: "form",
  list: { isOpen: false, filters: initialListFilters, open: {}, limits: {}, error: "", added: null },
  guide: { sampleId: null, act: 1, rewardsAct: 1, tab: "setup" },
  hiddenGroups: [],
  treeWords: {},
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

/** A text that is not a defence is the open choice. The second defence goes away when it becomes the main defence. */
export function chooseDefence({ choices, submission }: PlannerState, place: "main" | "second", value: string): Patch {
  const mainDefence = place === "main" ? (MAIN_DEFENCES.find((one) => one === value) ?? null) : choices.mainDefence;
  const secondDefence = place === "second" ? (SECOND_DEFENCES.find((one) => one === value) ?? null) : choices.secondDefence;
  return {
    choices: { ...choices, mainDefence, secondDefence: secondDefence === mainDefence ? null : secondDefence },
    submission: edited(submission),
  };
}

/** Locks a node of the passive tree, or removes its lock. The skill list does not use the locks, so its result stays. */
export function toggleLock({ choices }: PlannerState, { id, name }: BuildChoices["locks"][number]): Patch {
  const others = choices.locks.filter((lock) => lock.id !== id);
  return { choices: { ...choices, locks: others.length < choices.locks.length ? others : [...others, { id, name }] } };
}

/** An ascendancy of another class goes away. */
export function chooseClass({ choices, submission }: PlannerState, selected: string, data: PreviewData | undefined): Patch {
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
    submission: edited(submission),
  };
}

/** The class changes to the class of the ascendancy. */
export function chooseAscendancy({ choices, submission }: PlannerState, selected: string, data: PreviewData | undefined): Patch {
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
    submission: edited(submission),
  };
}

export function switchCharacter(
  { choices, submission }: PlannerState,
  character: Pick<BuildChoices, "characterClass" | "ascendancy">,
): Patch {
  return {
    choices: { ...choices, ...character, inferredCharacter: { characterClass: false, ascendancy: false } },
    classNotice: `Switched to ${character.characterClass} / ${character.ascendancy}`,
    submission: edited(submission),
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
  if (!name.trim()) return { draftError: "Choose a mechanic first." };
  if (data === undefined) return {};
  const mechanic = knownName(name, data);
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

/** Commits the open main skill text and opens the list (or a later view, which the caller sets), or stops at the first problem. focus is the ID of its field. */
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
  const submission = submissionOf(choices, data);
  const passes = submission.status === "ready" && blockingMessages(submission.result).length === 0;
  return { patch: { ...committed, submission, ...(passes ? { view: "list" as const } : {}) } };
}

/** The full result for these choices. The list view makes it again after each change of a choice. */
export function submissionOf(choices: BuildChoices, data: PreviewData): Submission {
  const result = previewSkillList(toBuildIntent(choices), data);
  return result.ok ? { status: "ready", result } : { status: "invalid", errors: result.errors };
}

/** Shows the form again. current is the last result of the list, so the form does not ask for an update. */
export const showForm = (current: Submission): Patch => ({ view: "form", submission: current });

/** Shows a view after the form again. The filters and the open groups of the list, and the choices, stay. */
export const showView = (view: Exclude<View, "form">): Patch => ({ view });

export const changeGuide = ({ guide }: PlannerState, change: Partial<GuideState>): Patch => ({ guide: { ...guide, ...change } });

export const toggleTreeGroup = ({ hiddenGroups }: PlannerState, group: TreeGroup): Patch => ({
  hiddenGroups: hiddenGroups.includes(group) ? hiddenGroups.filter((one) => one !== group) : [...hiddenGroups, group],
});

/** null: the menu goes back to its start. */
export const switchTreeWords = ({ treeWords }: PlannerState, change: Readonly<Record<string, boolean>> | null): Patch => ({ treeWords: change === null ? {} : { ...treeWords, ...change } });

/** The place of each view in the browser history. The entry of the form has no state. The tree and the guide are both after the list, so only one of them has an entry. */
const VIEW_PLACE: Readonly<Record<View, number>> = { form: 0, list: 1, tree: 2, guide: 2 };

/** The view of the current history entry. After a reload, the page shows the form, but the entry stays. */
export const viewOfEntry = (entry: unknown): View => {
  const view = (entry as { view?: unknown } | null)?.view;
  return typeof view === "string" && Object.hasOwn(VIEW_PLACE, view) ? (view as View) : "form";
};

/**
 * Moves the history to the entry of a view. It makes a new entry only for a later view, and also for the list between the form and that view.
 * True when the browser goes back. That is not immediate: "popstate" comes later.
 */
export function moveHistory(history: Pick<History, "state" | "pushState" | "replaceState" | "go">, view: View): boolean {
  const now = viewOfEntry(history.state);
  const steps = VIEW_PLACE[view] - VIEW_PLACE[now];
  if (steps === 2) history.pushState({ view: "list" }, "");
  if (steps > 0) history.pushState({ view }, "");
  else if (steps < 0) history.go(steps);
  else if (now !== view) history.replaceState({ view }, "");
  return steps < 0;
}

const changeList = ({ list }: PlannerState, change: Partial<ListState>): Patch => ({ list: { ...list, ...change } });

const changeFilters = (state: PlannerState, change: Partial<ListFilters>): Patch =>
  changeList(state, { filters: { ...state.list.filters, ...change } });

/** Two selected mechanics apply together. */
export function toggleMechanicFilter(state: PlannerState, name: string): Patch {
  const { mechanics } = state.list.filters;
  return changeFilters(state, {
    mechanics: mechanics.includes(name) ? mechanics.filter((item) => item !== name) : [...mechanics, name],
  });
}

export const chooseSource = (state: PlannerState, source: SourceFilter): Patch => changeFilters(state, { source });

export const toggleOtherAscendancies = (state: PlannerState): Patch =>
  changeFilters(state, { otherAscendancies: !state.list.filters.otherAscendancies });

export const setListOpen = (state: PlannerState, isOpen: boolean): Patch => changeList(state, { isOpen });

export const setGroupOpen = (state: PlannerState, id: GroupId, open: boolean): Patch =>
  changeList(state, { open: { ...state.list.open, [id]: open } });

export const showMore = (state: PlannerState, id: GroupId): Patch =>
  changeList(state, {
    limits: { ...state.list.limits, [id]: (state.list.limits[id] ?? SUGGESTION_STEP) + SUGGESTION_STEP },
  });

/** Adds the record of the list with the role "Must use". The rules are those of the additional-skill menu. */
export function addFromList(
  state: PlannerState,
  skill: { id: string; label: string },
  plannerData: PlannerData,
  weaponChecks: Parameters<typeof addSkill>[3],
): Patch {
  const { skillError, ...patch } = addSkill(state, skill.label, plannerData, weaponChecks);
  if (skillError) return changeList(state, { error: skillError });
  const added = { id: skill.id, label: skill.label };
  return { ...patch, skillError: "", ...changeList(state, { error: "", added }) };
}

/** Removes the additional skill with this record. */
export function removeFromList(state: PlannerState, id: string, plannerData: PlannerData): Patch {
  const { data, menus } = plannerData;
  if (data === undefined) return {};
  const mapped = mapChoices(state.choices, data, menus.mainSkillIds);
  const index = additionalSkillRecords(state.choices.additionalSkills, mapped, undefined).findIndex(
    ({ record }) => record?.resolvedId === id,
  );
  if (index < 0) return {};
  return { ...removeSkill(state, index, plannerData), ...changeList(state, { error: "", added: null }) };
}

/** The state after an action. A preference that the player removed also leaves the filter of the list. */
export function withPatch(state: PlannerState, patch: Patch): PlannerState {
  const next = { ...state, ...patch };
  const { filters } = next.list;
  const names = new Set(
    next.choices.preferences.filter(({ weight }) => weight !== MUST).map(({ mechanic }) => mechanic.trim()),
  );
  const mechanics = filters.mechanics.filter((name) => names.has(name));
  return mechanics.length === filters.mechanics.length
    ? next
    : { ...next, list: { ...next.list, filters: { ...filters, mechanics } } };
}
