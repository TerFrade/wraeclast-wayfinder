import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { skillRules } from "../../data/src/blueprint/skill-rules.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import {
  additionalSkillDescriptions,
  additionalSkillRecords,
  additionalSkillRows,
  additionalWeaponCheck,
  ascendancyFirst,
  ascendancyNote,
  orderAdditionalSkills,
  preferenceMatchLabels,
  ruleGroups,
  scoreAdditionalSkills,
} from "./additional-skills.js";
import { checkEquipment } from "./equipment.js";
import {
  alreadyAdditionalMessage,
  blockingMessages,
  buildStatus,
  chooseSourceMessage,
  disabledReasonId,
  fieldFeedback,
  issueFor,
  liveBlockers,
  NEVER_USE_POINTER,
  mainSkillLacksText,
  offHandUnavailable,
  ruleProblemText,
  type DataState,
  type Submission,
} from "./feedback.js";
import { ascendancyOptions, ENGINE_CHOICE, initialChoices, MUST, preferencePath, type BuildChoices } from "./form.js";
import {
  addFromList,
  addNeverUse,
  addPreference,
  addSkill,
  changeChoice,
  changeGuide,
  chooseAscendancy,
  chooseClass,
  chooseDefence,
  chooseSource,
  commitMainSkill,
  hasMechanic,
  initialState,
  leaveMainSkill,
  moveHistory,
  moveToNeverUse,
  moveToPreferences,
  removeFromList,
  removeNeverUse,
  removePreference,
  removeSkill,
  setGroupOpen,
  setListOpen,
  setPreferenceWeight,
  setSkillRole,
  showForm,
  showMore,
  showView,
  skillTextLabel,
  startPreview,
  submissionOf,
  switchCharacter,
  toggleLock,
  toggleMechanicFilter,
  toggleOtherAscendancies,
  switchTreeWords,
  toggleTreeGroup,
  typeMainSkill,
  typeMechanic,
  typeNeverUse,
  typeSkill,
  viewOfEntry,
  withPatch,
  type GuideState,
  type Patch,
  type PlannerState,
  type TreeGroup,
  type View,
} from "./planner-actions.js";
import { lostFocus, watchPress } from "./press.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { combinationInfo, mechanicInfo, skillInfo } from "./skill-info.js";
import {
  combinationRows,
  commonWeaponCheck,
  leftOut,
  listedSkills,
  mainSkillCombinations,
  mainSkillStatus,
  makeSkillList,
  makesList,
  skillNotes,
  ascendancySkills,
  worksWellLabel,
  worksWellText,
  withoutOtherAscendancies,
  type GroupId,
  type SourceFilter,
} from "./skill-list.js";
import {
  ailmentSuggestions,
  BUILD_AROUND_GROUP,
  BUILD_AROUND_TEXT,
  blockedMainSkillNames,
  canBeRules,
  checkMechanics,
  duplicatePreferences,
  mainSkillOptions,
  mapChoices,
  mechanicKeys,
  mechanicMatchText,
  mechanicMenuInfo,
  mechanicSearch,
  ruleName,
  sameMechanic,
  sameNameLabels,
  skillMenus,
  skillSuggestions,
  tagsToAdd,
  uniqueVariantNames,
  type SkillMenus,
} from "./suggestions.js";
import { treeBuildOf } from "./tree-build.js";

/** The heading of each view. A change of the view moves the focus to it. */
export const VIEW_HEADING_ID = "view-heading";

const NO_MENUS: SkillMenus = { mainSkillIds: new Set(), labels: new Map(), main: [], additional: [] };

/** The state of the page, the finished values for each section and the actions of the player. */
/** The form can hold the same preference two times. That entry is not valid, but the rules for a skill stay the same without it. */
function withoutRepeated(choices: BuildChoices, data: PreviewData): BuildChoices {
  const repeated = duplicatePreferences(choices.preferences.map(({ mechanic }) => mechanic), data);
  return { ...choices, preferences: choices.preferences.filter((_, index) => !repeated.has(index)) };
}

export function usePlanner(snapshot: DataState, start: Patch = {}) {
  const [state, setState] = useState<PlannerState>(() => ({ ...initialState, ...start }));
  const { choices, mechanicDraft, draftError, neverDraft, neverError } = state;
  const { skillDraft, skillError, mainSkillError, mainSkillDraft } = state;
  const data = snapshot.status === "ready" ? snapshot.data : undefined;

  const press = useRef<ReturnType<typeof watchPress> | null>(null);
  useEffect(() => {
    press.current = watchPress(document, window);
    return () => press.current?.stop();
  }, []);

  // The results below stay until one of their inputs changes. An open text field is not an input of the score calculation.
  const menus = useMemo(() => (data === undefined ? NO_MENUS : skillMenus(data)), [data]);
  const filters = useMemo(() => (data === undefined ? undefined : makeFilters(data.objects, data.rules)), [data]);
  const variantNames = useMemo(() => (data === undefined ? new Set<string>() : uniqueVariantNames(data)), [data]);
  const { mainSkill, mainSkillSelection, weapon, offHand, additionalSkills, characterClass, ascendancy } = choices;
  const { preferences, neverUse, acquisitionMode, inferredCharacter, mainDefence, secondDefence, locks } = choices;
  /** The choices of the skill list. The defences and the locks do not change the list, so a change of them must not make it again. */
  const listChoices = useMemo(
    (): BuildChoices => ({
      ...initialChoices,
      acquisitionMode,
      mainSkill,
      mainSkillSelection,
      characterClass,
      ascendancy,
      inferredCharacter,
      additionalSkills,
      weapon,
      offHand,
      preferences,
      neverUse,
    }),
    [acquisitionMode, mainSkill, mainSkillSelection, characterClass, ascendancy, inferredCharacter, additionalSkills, weapon, offHand, preferences, neverUse],
  );
  const blockedNames = useMemo(
    () => (data === undefined ? new Set<string>() : blockedMainSkillNames(additionalSkills, menus, data)),
    [additionalSkills, data, menus],
  );
  const mainOptions = useMemo(
    () => data && mainSkillOptions(menus.main, data, ascendancy, blockedNames),
    [data, menus, ascendancy, blockedNames],
  );
  const mapped = useMemo(
    () =>
      data === undefined
        ? undefined
        : mapChoices(
            {
              ...initialChoices,
              mainSkill,
              mainSkillSelection,
              weapon,
              offHand,
              additionalSkills,
              characterClass,
              ascendancy,
            },
            data,
            menus.mainSkillIds,
          ),
    [mainSkill, mainSkillSelection, weapon, offHand, additionalSkills, characterClass, ascendancy, data, menus],
  );
  const characterSources = useMemo(
    () => (mapped && data ? checkSkillAscendancies(mapped, data) : undefined),
    [mapped, data],
  );
  const editingMain = mainSkillDraft !== null;
  const live = useMemo(
    () => (data === undefined ? { blocked: false, sourceNeeded: false } : liveBlockers(listChoices, data, editingMain)),
    [listChoices, data, editingMain],
  );
  const selectedSkills = useMemo(
    () => (mapped ? [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills] : []),
    [mapped],
  );
  const selectedSkillIds = useMemo(
    () => new Set(selectedSkills.flatMap((skill) => (skill.resolvedId === null ? [] : [skill.resolvedId]))),
    [selectedSkills],
  );
  const suggested = useMemo(() => {
    if (data === undefined) return { tags: [], ailments: [] };
    const withKeys = (names: string[]) => {
      const keys = mechanicKeys(names, data);
      return names.map((name, index) => ({ name, key: keys[index]! }));
    };
    return {
      tags: withKeys(skillSuggestions(selectedSkills, data)),
      ailments: withKeys(ailmentSuggestions(selectedSkills, data)),
    };
  }, [selectedSkills, data]);
  const mainSkillId = mapped?.hard.mainSkill.resolvedId ?? null;
  const combinations = useMemo(
    () => (data && filters && mainSkillId !== null ? mainSkillCombinations(mainSkillId, data, filters) : undefined),
    [data, filters, mainSkillId],
  );
  const mechanics = useMemo(() => (data === undefined ? { menu: [], emptyField: [], search: [] } : mechanicSearch(data)), [data]);
  const mechanicDescriptions = useMemo(
    () => new Map(mechanics.search.map((item) => [item.name, mechanicMatchText(item)])),
    [mechanics],
  );
  const mechanicMenu = useMemo(() => mechanicMenuInfo(mechanics.search), [mechanics]);
  const checks = useMemo(
    () =>
      data === undefined
        ? []
        : checkMechanics(
            preferences.map((preference) => preference.mechanic),
            data,
          ),
    [preferences, data],
  );
  /** The open text, when it is the name of an effect. */
  const draftEffect = useMemo(() => {
    const name = mechanicDraft.trim();
    const check = data === undefined || name === "" ? undefined : checkMechanics([name], data)[0];
    return check?.isModifier ? check : undefined;
  }, [mechanicDraft, data]);
  const duplicates = useMemo(
    () =>
      data === undefined
        ? new Map<number, number>()
        : duplicatePreferences(
            preferences.map((preference) => preference.mechanic),
            data,
          ),
    [preferences, data],
  );
  const selectedKeys = useMemo(
    () => (data === undefined ? [] : mechanicKeys(preferences.map(({ mechanic }) => mechanic), data)),
    [preferences, data],
  );
  const neverKeys = useMemo(
    () => (data === undefined ? [] : mechanicKeys(neverUse, data)),
    [neverUse, data],
  );
  const canBeMust = useMemo(
    () =>
      data === undefined
        ? []
        : canBeRules(
            preferences.map((preference) => preference.mechanic),
            data,
          ),
    [preferences, data],
  );
  // Each menu leaves out its own mechanics and those of the other list.
  const availableMechanics = useMemo(() => {
    const available = (items: typeof mechanics.search, taken: readonly string[][]) =>
      items.filter(({ key }) => !taken.some((keys) => sameMechanic(keys, key))).map(({ name }) => name);
    const byHand = selectedKeys.filter((_, index) => preferences[index]?.source !== "skill");
    return {
      emptyField: available(mechanics.emptyField, [...byHand, ...neverKeys]),
      search: available(mechanics.search, [...byHand, ...neverKeys]),
      neverUse: available(
        mechanics.search.filter((item) => item.canBeRule),
        [...selectedKeys, ...neverKeys],
      ),
    };
  }, [mechanics, selectedKeys, preferences, neverKeys]);
  const mainSkillRecord = data?.objects.skills.find(({ id }) => id === mainSkillId);
  /** The main skill does not have a selected name that can score (D-126, decision 7). A "Must" has its own notice. */
  const mainSkillNote = (index: number): string | undefined => {
    const check = checks[index];
    if (mainSkillRecord === undefined || filters === undefined || !check || check.evidence === null) return undefined;
    if (preferences[index]?.weight === MUST || filters.matchOf(mainSkillRecord, check.evidence, check.target) !== null) return undefined;
    const { evidence, target } = check;
    const inList = disabledReason === undefined ? skillsInList()?.some((skill) => filters.matchOf(skill, evidence, target) !== null) : undefined;
    return mainSkillLacksText(menus.labels.get(mainSkillRecord.id) ?? mainSkillRecord.displayName, inList);
  };
  const firstBuildAround = checks.findIndex(({ name }) => mechanicMenu.groups.get(name) === BUILD_AROUND_GROUP);
  const tagButtons = (check: (typeof checks)[number] | undefined) =>
    check === undefined ? [] : tagsToAdd(check, mechanics.menu, [...selectedKeys, ...neverKeys]);
  const scoring = useMemo(
    () => (data ? scoreAdditionalSkills(data, preferences) : { rows: new Map(), unscored: [], ranking: undefined }),
    [data, preferences],
  );
  const equipment = checkEquipment(offHand, mapped, data, filters, menus.labels);
  const { pair, weaponId, offHandId } = equipment;
  const weaponChecks = useMemo(() => {
    const pending = Boolean((weapon.trim() && weaponId === null) || (offHand.trim() && offHandId === null));
    return new Map(
      menus.additional.map(
        ({ skill, label }) =>
          [
            label,
            data && filters
              ? additionalWeaponCheck(skill, data, filters, weaponId, offHandId, pair, pending)
              : { unavailable: false, reason: undefined },
          ] as const,
      ),
    );
  }, [menus, filters, weaponId, offHandId, pair, weapon, offHand, data]);
  const groups = useMemo(() => {
    if (data === undefined || filters === undefined) return undefined;
    const { mainSkillIds } = menus;
    const rules = mapChoices({ ...initialChoices, preferences, neverUse }, data, mainSkillIds);
    return ruleGroups(menus.additional, skillRules(rules, data.objects), filters);
  }, [data, filters, menus, preferences, neverUse]);
  const orderedSkills = useMemo(
    () => orderAdditionalSkills(menus.additional, selectedSkillIds, scoring.rows, groups),
    [menus, selectedSkillIds, scoring, groups],
  );
  const { options: orderedAdditional, dividerBefore: additionalDivider } = useMemo(
    () => ascendancyFirst(orderedSkills, data?.rules.ascendancyLinks ?? new Map(), ascendancy, groups),
    [orderedSkills, groups, data, ascendancy],
  );
  const additionalOptions = useMemo(() => orderedAdditional.map(({ label }) => label), [orderedAdditional]);
  const additionalDetails = useMemo(
    () =>
      new Map(
        orderedAdditional.map(({ skill, label }) => {
          const row = scoring.rows.get(skill.id);
          return [
            label,
            {
              score: row?.score ?? null,
              matches: preferenceMatchLabels(row?.matches ?? []),
              descriptions: additionalSkillDescriptions(skill),
              source: (data && ascendancyNote({ skill, label }, data.rules.ascendancyLinks)) ?? undefined,
              reason: weaponChecks.get(label)?.reason,
              rules: groups?.get(skill.id)?.labels ?? [],
            },
          ] as const;
        }),
      ),
    [orderedAdditional, scoring, weaponChecks, groups, data],
  );
  const unavailableAdditional = useMemo(
    () => new Set([...weaponChecks].filter(([, check]) => check.unavailable).map(([label]) => label)),
    [weaponChecks],
  );

  // The list has no copy of an old result. In the list, the result always comes from the choices of now.
  // This is the same in the tree and in the guide, because the panel there also shows the status of the build.
  const inList = state.view === "list" && data !== undefined;
  const afterForm = state.view !== "form" && data !== undefined;
  const submission = useMemo(
    () => (afterForm ? submissionOf(listChoices, data) : state.submission),
    [afterForm, listChoices, data, state.submission],
  );
  const result = afterForm && submission.status === "ready" ? submission.result : undefined;
  // The boxes and the form list need the result in the form also. The page makes it only when one of them needs it.
  const resultForBox = useMemo(() => {
    let made: Submission | undefined;
    return () => {
      if (result !== undefined || data === undefined) return result;
      made ??= submissionOf(withoutRepeated(listChoices, data), data);
      return made.status === "ready" ? made.result : undefined;
    };
  }, [result, listChoices, data]);
  // For the box of a skill that a "Must" or a "Never use" removed.
  const resultWithoutRules = useMemo(() => {
    let made: Submission | undefined;
    return () => {
      const preferences = listChoices.preferences.filter(({ weight }) => weight !== MUST);
      if (data === undefined || (preferences.length === listChoices.preferences.length && listChoices.neverUse.length === 0)) return undefined;
      // The other preferences stay, because a warning can be about one of them.
      made ??= submissionOf(withoutRepeated({ ...listChoices, preferences, neverUse: [] }, data), data);
      return made.status === "ready" ? made.result : undefined;
    };
  }, [listChoices, data]);
  const inTree = state.view === "tree" && data !== undefined;
  const treeBuild = useMemo(
    () =>
      inTree && mapped !== undefined
        ? treeBuildOf({ mapped, weaponId, offHandId, mainDefence, secondDefence, preferences, options: orderedSkills, groups, scores: scoring.rows, data, ascendancy })
        : undefined,
    [inTree, mapped, weaponId, offHandId, mainDefence, secondDefence, preferences, orderedSkills, groups, scoring, data, ascendancy],
  );
  /** The skills in the list for the present choices. undefined when the choices make no list, or when a conflict stops it. */
  const skillsInList = useMemo(() => {
    let skills: PreviewData["objects"]["skills"] | undefined;
    return () => {
      const current = resultForBox();
      if (current === undefined || data === undefined || !makesList(current) || blockingMessages(current).length > 0) return undefined;
      if (skills === undefined) {
        const ids = new Set(withoutOtherAscendancies(listedSkills(current, data, menus.labels), state.list.filters).map(({ id }) => id));
        skills = data.objects.skills.filter(({ id }) => ids.has(id));
      }
      return skills;
    };
  }, [resultForBox, data, menus, state.list.filters]);
  const formCombinations = useMemo(() => {
    const current = afterForm || combinations === undefined ? undefined : resultForBox();
    if (current === undefined || combinations === undefined || data === undefined || filters === undefined) return undefined;
    const skills = combinationRows(current, listedSkills(current, data, menus.labels), combinations, data, filters);
    return skills.length === 0
      ? undefined
      : { mainSkillId: combinations.mainSkill.id, title: worksWellText(combinations), skills };
  }, [afterForm, combinations, resultForBox, data, filters, menus]);
  const listed = useMemo(
    () => (result && data ? listedSkills(result, data, menus.labels) : []),
    [result, data, menus],
  );
  const list = useMemo(
    () => result && makeSkillList(result, listed, state.list.filters),
    [result, listed, state.list.filters],
  );
  const ownSkills = useMemo(
    () =>
      result && data && filters
        ? ascendancySkills(result, listed, { data, options: menus.additional, filters, scores: scoring.rows })
        : undefined,
    [result, listed, data, filters, menus, scoring],
  );

  const characterConflict = Boolean(characterSources?.blocking.length);
  const disabledReason = disabledReasonId({
    ready: data !== undefined,
    characterConflict,
    equipmentConflictField: equipment.conflict === undefined ? undefined : equipment.field,
    live,
  });
  const issue = (path: string) => issueFor(submission, path, data?.rules);
  const messages = result === undefined ? [] : blockingMessages(result, issue("target.mainSkill.requestedName"));
  const blocked = data !== undefined && (disabledReason !== undefined || messages.length > 0);
  const listHidden = inList && (blocked || result === undefined);
  const ruleProblems = live.ruleProblems ?? [];
  const neverConflicts = ruleProblems.filter(({ kind, blocking }) => kind === "never" && blocking);
  const mainSkillText = menus.labels.get(mainSkillSelection?.recordId ?? "") ?? mainSkill;
  const mainSkillSource = editingMain ? undefined : mainOptions?.descriptions.get(mainSkillText);
  const noOffHand = offHandUnavailable(weapon, data?.objects.weaponTypes ?? []);
  const ofField = (field: "weapon" | "offHand", text: string | undefined) =>
    equipment.field === field ? text : undefined;
  const ascendancies = ascendancyOptions(characterClass, data?.objects.ascendancies ?? []);

  /**
   * For an action that uses the state of the last render. Its patch can hold all choices.
   * Do not call it after another action in the same event: it can remove the change of that action.
   */
  const apply = (patch: Patch) => setState((previous) => withPatch(previous, patch));
  /** For an action that uses the newest state. */
  const update = (action: (previous: PlannerState) => Patch) =>
    setState((previous) => withPatch(previous, action(previous)));
  const change = (key: "weapon" | "offHand", value: string) => update((previous) => changeChoice(previous, key, value));
  const plannerData = { data, menus };
  const mechanicButton = ({ name, key }: { name: string; key: string[] }) => ({
    name,
    /** The place of the selected preference, or -1. */
    index: selectedKeys.findIndex((keys) => sameMechanic(keys, key)),
    neverUse: neverKeys.some((keys) => sameMechanic(keys, key)),
  });

  const leaving = useRef(false);
  /**
   * Opens the list when the checks pass. If they do not, the form stays and shows the first problem.
   * The tree opens in the same way. With an entry of the tree or of the guide, "Forward" also does this.
   */
  const openList = (view: Exclude<View, "form"> = "list") => {
    if (data === undefined || disabledReason !== undefined) return;
    const { patch, focus } = startPreview(state, data, menus);
    apply(patch.view === undefined ? patch : { ...patch, view });
    // The field that loses the focus can commit its text now. So the patch comes first.
    if (focus !== undefined) document.getElementById(focus)?.focus();
    // After a reload in the tree or in the guide, the form has the entry of that view. The page then goes back to the entry of the list.
    if (patch.view !== undefined && !leaving.current) leaving.current = moveHistory(window.history, view);
  };

  const nextFocus = useRef<string | null>(null);
  /** Goes back to the form, and then to a field of it. The history does not become longer. */
  const openForm = (field: string | null = null) => {
    nextFocus.current = field;
    // The browser does not go back immediately. A second click must not leave the page.
    if (leaving.current) return;
    leaving.current = moveHistory(window.history, "form");
    if (!leaving.current) apply(showForm(submission));
  };
  /** Opens a view that has its entry after the list. */
  const openAfterList = (view: "tree" | "guide") => {
    if (leaving.current) return;
    if (state.view === "form") return openList(view);
    apply(showView(view));
    moveHistory(window.history, view);
  };
  /** Goes back from the tree or from the guide to the list. */
  const backToList = () => {
    if (!leaving.current) leaving.current = moveHistory(window.history, "list");
  };

  // Without a list of dependencies, the listener always has the state of the last render.
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      leaving.current = false;
      const view = viewOfEntry(event.state);
      if (view === state.view) return;
      if (view === "form") apply(showForm(submission));
      else if (state.view === "form") openList(view);
      else apply(showView(view));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  });
  // The page sets the scroll position on a change of the view, so the browser must not restore an old one.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);
  const shownView = useRef(state.view);
  useEffect(() => {
    if (shownView.current === state.view) return;
    shownView.current = state.view;
    const field = nextFocus.current === null ? null : document.getElementById(nextFocus.current);
    nextFocus.current = null;
    if (field === null) {
      window.scrollTo(0, 0);
      document.getElementById(VIEW_HEADING_ID)?.focus({ preventScroll: true });
      return;
    }
    field.focus();
    if (field instanceof HTMLInputElement) field.select();
  }, [state.view]);
  // The control that the player used last. A click counts also when the browser does not give the button the focus.
  const lastUsed = useRef<Element | null>(null);
  useEffect(() => {
    const use = ({ target }: Event) => {
      // The icon in a button can change while the button stays.
      if (target instanceof Element) lastUsed.current = target.closest("button") ?? target;
    };
    document.addEventListener("focusin", use, true);
    document.addEventListener("click", use, true);
    return () => {
      document.removeEventListener("focusin", use, true);
      document.removeEventListener("click", use, true);
    };
  }, []);
  // A conflict hides the list and the button that has the focus. The focus then goes to the heading above the conflict.
  useEffect(() => {
    if (inList && lostFocus(lastUsed.current)) document.getElementById(VIEW_HEADING_ID)?.focus();
  }, [inList, listHidden]);

  /** The last added skill, while it is in the build. */
  const added = state.list.added !== null && selectedSkillIds.has(state.list.added.id) ? state.list.added : undefined;

  /** The data of the information box of a skill, without its notes. */
  const boxInfo = (id: string, weaponSource: string | null) =>
    data === undefined || filters === undefined || scoring.ranking === undefined
      ? null
      : skillInfo(id, { data, filters, labels: menus.labels, scores: scoring.rows, ranking: scoring.ranking, weaponSource });

  return {
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      openList();
    },
    disabledReason,
    view: state.view,
    editChoices: () => openForm(),
    /** undefined when the page data has no sample guides or no campaign rewards. */
    openGuide: data?.sampleGuides && data.campaign && (() => openAfterList("guide")),
    openTree: () => openAfterList("tree"),
    backToList,
    status: buildStatus(snapshot.status, submission, blocked),
    errors: submission.status === "invalid" ? submission.errors : [],
    /** The committed main skill. A name without a record has no information box. */
    mainSkill: mainSkill.trim() === "" ? undefined : { id: mainSkillId, name: mainSkillText },
    /** The data of the information box. */
    info: {
      skill(id: string) {
        if (data === undefined || filters === undefined || scoring.ranking === undefined) return null;
        const current = resultForBox();
        const { weaponSource, notes, warnings } =
          current === undefined
            ? { weaponSource: null, notes: [], warnings: [] }
            : skillNotes(current, id, variantNames, resultWithoutRules);
        const info = boxInfo(id, weaponSource);
        const found = combinations?.bySkill.get(id);
        const combination =
          combinations && found
            ? combinationInfo(
                found,
                combinations.mainSkill.name,
                data.combinationSkills?.get(id)?.name ?? "",
                commonWeaponCheck(combinations.mainSkill.id, data, filters)(id),
              )
            : null;
        return info && { ...info, notes, warnings, combination };
      },
      mechanic: (name: string) =>
        data && filters ? mechanicInfo(name, mainSkillId, { data, filters, labels: menus.labels }) : null,
    },
    /** The sample guide. undefined while the page shows a different view. It does not use the choices of the player. */
    guide:
      state.view === "guide" && data?.sampleGuides && data.campaign
        ? {
            samples: data.sampleGuides,
            campaign: data.campaign,
            ...state.guide,
            change: (change: Partial<GuideState>) => update((previous) => changeGuide(previous, change)),
          }
        : undefined,
    /** The passive tree of the build. undefined while the page shows a different view. */
    tree:
      treeBuild && data
        ? {
            className: characterClass,
            ascendancy,
            build: treeBuild,
            locks,
            hiddenGroups: state.hiddenGroups,
            /** The tags of a skill, the same as in its information box. A mechanic that only the skill text gives is not a tag. */
            tagsOf: (id: string) => boxInfo(id, null)?.mechanics.flatMap(({ name, fromText }) => (fromText ? [] : [name])) ?? [],
            words: state.treeWords,
            switchWords: (change: Readonly<Record<string, boolean>> | null) => update((previous) => switchTreeWords(previous, change)),
            toggleLock: (lock: BuildChoices["locks"][number]) => update((previous) => toggleLock(previous, lock)),
            toggleGroup: (group: TreeGroup) => update((previous) => toggleTreeGroup(previous, group)),
            /** Puts the suggested off-hand into the choices. The field uses the name of the item. */
            useOffHand: (id: string) => change("offHand", data.objects.weaponTypes.find((type) => type.id === id)?.name ?? id),
            chooseClass: () => openForm("character-class"),
          }
        : undefined,
    /** The names of the locked nodes. */
    locks: locks.map(({ name }) => name),
    defences: {
      main: mainDefence,
      second: secondDefence,
      choose: (place: "main" | "second", value: string) => update((previous) => chooseDefence(previous, place, value)),
    },
    /** The skill list. undefined while the page shows a different view. */
    list: !inList
      ? undefined
      : {
          hidden: listHidden,
          /** The conflicts that no other notice of the list view shows. */
          conflicts:
            disabledReason === "character-conflict" ||
            disabledReason === "live-conflict" ||
            disabledReason === "never-use-conflict"
              ? []
              : [...new Set(messages)],
          result,
          content: list,
          mainSkill: result && data ? mainSkillStatus(result, data, menus.labels, variantNames) : null,
          leftOut: result && leftOut(result),
          worksWellLabel: (id: string) => worksWellLabel(combinations, id),
          /** The skills of the selected ascendancy. The page always shows them. */
          ascendancy: ownSkills,
          isOpen: state.list.isOpen,
          open: state.list.open,
          limits: state.list.limits,
          source: state.list.filters.source,
          showsOtherAscendancies: state.list.filters.otherAscendancies,
          added,
          error: state.list.error,
          add: (skill: { id: string; label: string }) => apply(addFromList(state, skill, plannerData, weaponChecks)),
          remove: (id: string) => update((previous) => removeFromList(previous, id, plannerData)),
          toggleMechanic: (name: string) => update((previous) => toggleMechanicFilter(previous, name)),
          chooseSource: (source: SourceFilter) => update((previous) => chooseSource(previous, source)),
          toggleOtherAscendancies: () => update(toggleOtherAscendancies),
          setOpen: (open: boolean) => update((previous) => setListOpen(previous, open)),
          setGroupOpen: (id: GroupId, open: boolean) => update((previous) => setGroupOpen(previous, id, open)),
          showMore: (id: GroupId) => update((previous) => showMore(previous, id)),
        },
    notices: {
      live: disabledReason === "live-conflict" ? live.notice : undefined,
      class: !live.blocked && !characterConflict ? state.classNotice : "",
      character:
        characterSources && characterConflict
          ? {
              message:
                characterSources.common.length === 0 ? characterSources.blocking.at(-1) : characterSources.blocking[0],
              common: characterSources.common,
            }
          : undefined,
      switchTo: (character: Pick<BuildChoices, "characterClass" | "ascendancy">) =>
        update((previous) => switchCharacter(previous, character)),
    },
    character: {
      acquisitionMode: choices.acquisitionMode,
      characterClass: characterClass || ENGINE_CHOICE,
      classes: [ENGINE_CHOICE, ...(data?.objects.classes.map((item) => item.name) ?? [])],
      ascendancy: ascendancy || ENGINE_CHOICE,
      ascendancies,
      chooseMode: (mode: BuildChoices["acquisitionMode"]) =>
        update((previous) => changeChoice(previous, "acquisitionMode", mode)),
      chooseClass: (selected: string) => update((previous) => chooseClass(previous, selected, data)),
      chooseAscendancy: (selected: string) => update((previous) => chooseAscendancy(previous, selected, data)),
    },
    skills: {
      mainSkill: {
        value: mainSkillDraft ?? mainSkillText,
        options: mainOptions?.options ?? [],
        /** The records of the name in the field, when there is more than one (C1). The menu opens with them. */
        firstOptions: sameNameLabels(mainSkillDraft ?? mainSkill, menus.main, mainOptions?.options ?? []),
        dividerBefore: mainOptions?.dividerBefore,
        descriptions: mainOptions?.descriptions,
        skillTexts: mainOptions?.skillTexts,
        source: mainSkillSource,
        feedback: fieldFeedback("mainSkill", {
          messages:
            mainSkillDraft !== null
              ? [
                  blockedNames.has(mainSkillDraft.trim().toLowerCase())
                    ? alreadyAdditionalMessage(skillTextLabel(mainSkillDraft, menus.main))
                    : undefined,
                ]
              : [
                  mainSkillError,
                  live.sourceNeeded ? chooseSourceMessage(mainSkill.trim()) : live.refused,
                  equipment.conflict === undefined ? issue("target.mainSkill.requestedName") : undefined,
                  neverConflicts.some(({ role }) => role === "main") ? NEVER_USE_POINTER : undefined,
                ],
          characterConflict: characterSources?.main?.conflict === true,
          helpId: mainSkillSource ? "main-skill-source" : undefined,
        }),
        type: (value: string) => update((previous) => typeMainSkill(previous, value)),
        select: (value: string) => apply(commitMainSkill(state, value, plannerData)),
        leave: () => {
          const leave = () => update((previous) => leaveMainSkill(previous, plannerData));
          if (press.current === null) leave();
          else press.current.run(leave);
        },
      },
      weapon: {
        value: weapon,
        options: equipment.weapons,
        dividerBefore: equipment.weaponDivider,
        feedback: fieldFeedback("weapon", {
          messages: [
            ofField("weapon", equipment.conflict),
            equipment.conflict === undefined ? issue("weapon.requestedName") : undefined,
          ],
          notice: ofField("weapon", equipment.notice),
        }),
        change: (value: string) => change("weapon", value),
      },
      requirement: equipment.requirement ? { skill: mainSkillText, weapon: equipment.requirement } : undefined,
      offHand: {
        value: offHand,
        options: equipment.offHands,
        unavailable: noOffHand,
        feedback: fieldFeedback("offHand", {
          messages: [ofField("offHand", equipment.conflict), issue("offHand.requestedName")],
          notice: ofField("offHand", equipment.notice),
          helpId: noOffHand ? "off-hand-help" : undefined,
        }),
        change: (value: string) => change("offHand", value),
      },
    },
    preferences: {
      ready: data !== undefined,
      draft: mechanicDraft,
      error: draftError,
      /** The draft names a mechanic of the other list, so the page offers to move it. */
      canMove: draftError !== "" && data !== undefined && hasMechanic(neverUse, mechanicDraft, data),
      /** What the page says about an effect in the open text, and the tags in its name. */
      draftProblem: draftEffect?.problem ?? undefined,
      draftTags: tagButtons(draftEffect),
      options: availableMechanics.emptyField,
      searchOptions: availableMechanics.search,
      descriptions: mechanicDescriptions,
      ...mechanicMenu,
      suggestions: suggested.tags.map(mechanicButton),
      /** The ailments that the selected skills can cause. */
      causes: suggested.ailments.map(mechanicButton),
      rows: preferences.map(({ mechanic, weight }, index) => ({
        mechanic,
        weight,
        message: duplicates.has(index)
          ? "Already selected above. Change its weight instead or remove this entry."
          : issue(preferencePath(preferences, index)),
        problem: checks[index]?.problem ?? undefined,
        /** Information about the choice. It is not a problem. */
        notes: [mainSkillNote(index), index === firstBuildAround ? BUILD_AROUND_TEXT : undefined].filter((note) => note !== undefined),
        tags: tagButtons(checks[index]),
        canBeMust: canBeMust[index] ?? false,
        /** The main skill does not have this "Must". */
        notice: ruleProblems
          .filter((problem) => problem.kind === "must" && problem.mechanic === mechanic)
          .map(ruleProblemText)[0],
      })),
      type: (value: string) => apply(typeMechanic(value)),
      add: (name: string, from: "manual" | "skill" = "manual") =>
        apply(addPreference(state, name, from, selectedKeys, data)),
      setWeight: (index: number, value: string) => apply(setPreferenceWeight(state, index, value, data)),
      remove: (index: number) => apply(removePreference(state, index)),
      moveHere: () => data && apply(moveToPreferences(state, mechanicDraft, data)),
    },
    neverUse: {
      ready: data !== undefined,
      draft: neverDraft,
      error: neverError,
      /** The draft names a preference that can be a "Never use", so the page offers to move it. */
      canMove:
        neverError !== "" &&
        data !== undefined &&
        ruleName(neverDraft, data) !== null &&
        hasMechanic(
          preferences.map((preference) => preference.mechanic),
          neverDraft,
          data,
        ),
      options: availableMechanics.neverUse,
      ...mechanicMenu,
      names: neverUse,
      /** One entry for each rule that a required skill breaks. */
      conflicts: [...new Set(neverConflicts.map(({ mechanic }) => mechanic))].map((mechanic) => {
        const problems = neverConflicts.filter((problem) => problem.mechanic === mechanic);
        return {
          mechanic,
          texts: problems.map(ruleProblemText),
          mainSkill: problems.some(({ role }) => role === "main"),
          required: problems
            .filter(({ role }) => role === "required")
            .map(({ skillId, skill }) => ({
              skill,
              index: additionalSkillRecords(additionalSkills, mapped, undefined).findIndex(
                ({ skill: { mode }, record }) => mode === "required" && record?.resolvedId === skillId,
              ),
            })),
        };
      }),
      warnings: ruleProblems.filter(({ kind, blocking }) => kind === "never" && !blocking).map(ruleProblemText),
      type: (value: string) => apply(typeNeverUse(value)),
      add: (name: string) => apply(addNeverUse(state, name, data)),
      remove: (mechanic: string) => apply(removeNeverUse(state, mechanic)),
      moveHere: () => data && apply(moveToNeverUse(state, neverDraft, data)),
      changeMainSkill: () => {
        const field = document.getElementById("mainSkill");
        if (field === null) openForm("mainSkill");
        else field.focus();
        if (field instanceof HTMLInputElement) field.select();
      },
      makeInterested: (index: number) => apply(setSkillRole(state, index, "interested", plannerData)),
    },
    additional: {
      draft: skillDraft,
      error: skillError,
      options: additionalOptions,
      dividerBefore: additionalDivider,
      details: additionalDetails,
      unavailable: unavailableAdditional,
      unscored: scoring.unscored,
      rows: additionalSkillRows(additionalSkills, {
        data,
        mapped,
        characterSources,
        labels: menus.labels,
        checks: weaponChecks,
      }).map((row) => ({
        ...row,
        warnings: ruleProblems
          .filter(({ role, skillId, blocking }) => role === row.mode && skillId === row.id && !blocking)
          .map(ruleProblemText),
      })),
      type: (value: string) => apply(typeSkill(value)),
      add: (value: string) => apply(addSkill(state, value, plannerData, weaponChecks)),
      setRole: (index: number, value: string) => apply(setSkillRole(state, index, value, plannerData)),
      remove: (index: number) => apply(removeSkill(state, index, plannerData)),
      /** The skills that work well with the main skill. undefined when there is none, and in the list view. */
      combinations: formCombinations && {
        ...formCombinations,
        add(label: string) {
          // The open text of the search field stays, because this button does not use it.
          const { skillDraft: _open, ...patch } = addSkill(state, label, plannerData, weaponChecks);
          apply(patch);
        },
        remove: (id: string) => update((previous) => removeFromList(previous, id, plannerData)),
      },
    },
  };
}

export type Planner = ReturnType<typeof usePlanner>;
export type PlannerList = NonNullable<Planner["list"]>;
export type PlannerGuide = NonNullable<Planner["guide"]>;
export type PlannerTree = NonNullable<Planner["tree"]>;
