import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { skillRules } from "../../data/src/blueprint/skill-rules.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import {
  additionalSkillDescriptions,
  additionalSkillRecords,
  additionalSkillRows,
  additionalWeaponCheck,
  orderAdditionalSkills,
  preferenceMatchLabels,
  ruleGroups,
  scoreAdditionalSkills,
} from "./additional-skills.js";
import { checkEquipment } from "./equipment.js";
import {
  alreadyAdditionalMessage,
  chooseSourceMessage,
  disabledReasonId,
  fieldFeedback,
  issueFor,
  liveBlockers,
  NEVER_USE_POINTER,
  offHandUnavailable,
  ruleProblemText,
  statusText,
  type DataState,
} from "./feedback.js";
import { ascendancyOptions, ENGINE_CHOICE, initialChoices, preferencePath, type BuildChoices } from "./form.js";
import {
  addNeverUse,
  addPreference,
  addSkill,
  changeChoice,
  chooseAscendancy,
  chooseClass,
  commitMainSkill,
  hasMechanic,
  initialState,
  leaveMainSkill,
  moveToNeverUse,
  moveToPreferences,
  removeNeverUse,
  removePreference,
  removeSkill,
  setPreferenceWeight,
  setSkillRole,
  skillTextLabel,
  startPreview,
  switchCharacter,
  typeMainSkill,
  typeMechanic,
  typeNeverUse,
  typeSkill,
  type Patch,
  type PlannerState,
} from "./planner-actions.js";
import { watchPress } from "./press.js";
import {
  blockedMainSkillNames,
  canBeRules,
  checkMechanics,
  duplicatePreferences,
  mainSkillOptions,
  mapChoices,
  mechanicKey,
  mechanicMatchText,
  mechanicSearch,
  ruleName,
  sameMechanic,
  skillMenus,
  skillSuggestions,
  tagsToAdd,
  uniqueVariantNames,
  type SkillMenus,
} from "./suggestions.js";

const NO_MENUS: SkillMenus = { mainSkillIds: new Set(), labels: new Map(), main: [], additional: [] };

/** The state of the page, the finished values for each section and the actions of the player. */
export function usePlanner(snapshot: DataState, start: Patch = {}) {
  const [state, setState] = useState<PlannerState>(() => ({ ...initialState, ...start }));
  const { choices, submission, mechanicDraft, draftError, neverDraft, neverError } = state;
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
  const { preferences, neverUse } = choices;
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
    () => (data === undefined ? { blocked: false, sourceNeeded: false } : liveBlockers(choices, data, editingMain)),
    [choices, data, editingMain],
  );
  const selectedSkills = useMemo(
    () => (mapped ? [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills] : []),
    [mapped],
  );
  const selectedSkillIds = useMemo(
    () => new Set(selectedSkills.flatMap((skill) => (skill.resolvedId === null ? [] : [skill.resolvedId]))),
    [selectedSkills],
  );
  const suggested = useMemo(
    () =>
      data === undefined
        ? []
        : skillSuggestions(selectedSkills, data).map((name) => ({ name, key: mechanicKey(name, data) })),
    [selectedSkills, data],
  );
  const mechanics = useMemo(() => (data === undefined ? { menu: [], search: [] } : mechanicSearch(data)), [data]);
  const mechanicDescriptions = useMemo(
    () => new Map(mechanics.search.map((item) => [item.name, mechanicMatchText(item)])),
    [mechanics],
  );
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
    () => (data === undefined ? [] : preferences.map((preference) => mechanicKey(preference.mechanic, data))),
    [preferences, data],
  );
  const neverKeys = useMemo(
    () => (data === undefined ? [] : neverUse.map((mechanic) => mechanicKey(mechanic, data))),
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
      menu: available(mechanics.menu, [...byHand, ...neverKeys]),
      search: available(mechanics.search, [...byHand, ...neverKeys]),
      neverUse: available(
        mechanics.search.filter((item) => item.canBeRule),
        [...selectedKeys, ...neverKeys],
      ),
    };
  }, [mechanics, selectedKeys, preferences, neverKeys]);
  const tagButtons = (check: (typeof checks)[number] | undefined) =>
    check === undefined ? [] : tagsToAdd(check, mechanics.menu, [...selectedKeys, ...neverKeys]);
  const scoring = useMemo(
    () => (data ? scoreAdditionalSkills(data, preferences) : { rows: new Map(), unscored: [] }),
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
  const orderedAdditional = useMemo(
    () => orderAdditionalSkills(menus.additional, selectedSkillIds, scoring.rows, groups),
    [menus, selectedSkillIds, scoring, groups],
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
              reason: weaponChecks.get(label)?.reason,
              rules: groups?.get(skill.id)?.labels ?? [],
            },
          ] as const;
        }),
      ),
    [orderedAdditional, scoring, weaponChecks, groups],
  );
  const unavailableAdditional = useMemo(
    () => new Set([...weaponChecks].filter(([, check]) => check.unavailable).map(([label]) => label)),
    [weaponChecks],
  );

  const characterConflict = Boolean(characterSources?.blocking.length);
  const disabledReason = disabledReasonId({
    ready: data !== undefined,
    characterConflict,
    equipmentConflictField: equipment.conflict === undefined ? undefined : equipment.field,
    live,
  });
  const issue = (path: string) => issueFor(submission, path, data?.rules.weaponRequirements);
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
  const apply = (patch: Patch) => setState((previous) => ({ ...previous, ...patch }));
  /** For an action that uses the newest state. */
  const update = (action: (previous: PlannerState) => Patch) =>
    setState((previous) => ({ ...previous, ...action(previous) }));
  const change = (key: "weapon" | "offHand", value: string) => update((previous) => changeChoice(previous, key, value));
  const plannerData = { data, menus };

  return {
    submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (data === undefined || disabledReason !== undefined) return;
      const { patch, focus } = startPreview(state, data, menus);
      apply(patch);
      // The field that loses the focus can commit its text now. So the patch comes first.
      if (focus !== undefined) document.getElementById(focus)?.focus();
    },
    disabledReason,
    preferenceCount: preferences.length,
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
        dividerBefore: mainOptions?.dividerBefore,
        descriptions: mainOptions?.descriptions,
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
      options: availableMechanics.menu,
      searchOptions: availableMechanics.search,
      descriptions: mechanicDescriptions,
      suggestions: suggested.map(({ name, key }) => ({
        name,
        /** The place of the selected preference, or -1. */
        index: selectedKeys.findIndex((keys) => sameMechanic(keys, key)),
        neverUse: neverKeys.some((keys) => sameMechanic(keys, key)),
      })),
      rows: preferences.map(({ mechanic, weight }, index) => ({
        mechanic,
        weight,
        message: duplicates.has(index)
          ? "Already selected above. Change its weight instead or remove this entry."
          : issue(preferencePath(preferences, index)),
        problem: checks[index]?.problem ?? undefined,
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
      makeInterested: (index: number) => apply(setSkillRole(state, index, "interested", plannerData)),
    },
    additional: {
      draft: skillDraft,
      error: skillError,
      options: additionalOptions,
      details: additionalDetails,
      unavailable: unavailableAdditional,
      unscored: scoring.unscored,
      rows: additionalSkillRows(additionalSkills, {
        data,
        mapped,
        characterSources,
        labels: menus.labels,
        checks: weaponChecks,
        scores: scoring.rows,
      }),
      type: (value: string) => apply(typeSkill(value)),
      add: (value: string) => apply(addSkill(state, value, plannerData, weaponChecks)),
      setRole: (index: number, value: string) => apply(setSkillRole(state, index, value, plannerData)),
      remove: (index: number) => apply(removeSkill(state, index, plannerData)),
    },
    preview: {
      status: statusText(snapshot.status, submission),
      submission,
      requestedMainSkill: mainSkill,
      mainSkillMessage: issue("target.mainSkill.requestedName"),
      variantNames,
      skillLabels: menus.labels,
    },
  };
}

export type Planner = ReturnType<typeof usePlanner>;
