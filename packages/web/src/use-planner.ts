import { useMemo, useState, type FormEvent } from "react";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import {
  additionalSkillDescriptions,
  additionalSkillRows,
  additionalWeaponCheck,
  orderAdditionalSkills,
  preferenceMatchLabels,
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
  offHandUnavailable,
  statusText,
  type DataState,
} from "./feedback.js";
import { ascendancyOptions, ENGINE_CHOICE, initialChoices, type BuildChoices } from "./form.js";
import {
  addPreference,
  addSkill,
  changeChoice,
  chooseAscendancy,
  chooseClass,
  commitMainSkill,
  initialState,
  removePreference,
  removeSkill,
  setPreferenceWeight,
  setSkillRole,
  startPreview,
  switchCharacter,
  typeMainSkill,
  typeMechanic,
  typeSkill,
  type Patch,
  type PlannerState,
} from "./planner-actions.js";
import {
  blockedMainSkillNames,
  duplicatePreferences,
  mainSkillOptions,
  mapChoices,
  mechanicKey,
  mechanicMatchText,
  mechanicSearch,
  mechanicsWithoutEffect,
  sameMechanic,
  skillMenus,
  skillSuggestions,
  uniqueVariantNames,
  type SkillMenus,
} from "./suggestions.js";

const NO_MENUS: SkillMenus = { mainSkillIds: new Set(), labels: new Map(), main: [], additional: [] };

/** The state of the page, the finished values for each section and the actions of the player. */
export function usePlanner(snapshot: DataState, start: Patch = {}) {
  const [state, setState] = useState<PlannerState>(() => ({ ...initialState, ...start }));
  const { choices, submission, mechanicDraft, draftError, skillDraft, skillError, mainSkillError, mainSkillDraft } =
    state;
  const data = snapshot.status === "ready" ? snapshot.data : undefined;

  // The results below stay until one of their inputs changes. An open text field is not an input of the score calculation.
  const menus = useMemo(() => (data === undefined ? NO_MENUS : skillMenus(data)), [data]);
  const filters = useMemo(() => (data === undefined ? undefined : makeFilters(data.objects, data.rules)), [data]);
  const variantNames = useMemo(() => (data === undefined ? new Set<string>() : uniqueVariantNames(data)), [data]);
  const { mainSkill, mainSkillSelection, weapon, offHand, additionalSkills, characterClass, ascendancy, preferences } =
    choices;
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
  const withoutEffect = useMemo(
    () =>
      data === undefined
        ? new Set<string>()
        : mechanicsWithoutEffect(
            preferences.map((preference) => preference.mechanic),
            data,
          ),
    [preferences, data],
  );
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
  const availableMechanics = useMemo(() => {
    const available = (items: typeof mechanics.search) =>
      items
        .filter(
          ({ key }) =>
            !selectedKeys.some(
              (selected, index) => preferences[index]?.source !== "skill" && sameMechanic(selected, key),
            ),
        )
        .map(({ name }) => name);
    return { menu: available(mechanics.menu), search: available(mechanics.search) };
  }, [mechanics, selectedKeys, preferences]);
  const scoring = useMemo(
    () => (data ? scoreAdditionalSkills(data, preferences) : { rows: new Map(), unscored: [] }),
    [data, preferences],
  );
  const equipment = checkEquipment(offHand, mapped, data, filters);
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
  const orderedAdditional = useMemo(
    () => orderAdditionalSkills(menus.additional, selectedSkillIds, scoring.rows),
    [menus, selectedSkillIds, scoring],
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
            },
          ] as const;
        }),
      ),
    [orderedAdditional, scoring, weaponChecks],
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
                    ? alreadyAdditionalMessage(mainSkillDraft)
                    : undefined,
                ]
              : [
                  mainSkillError,
                  live.sourceNeeded ? chooseSourceMessage(mainSkill.trim()) : undefined,
                  equipment.conflict === undefined ? issue("target.mainSkill.requestedName") : undefined,
                ],
          characterConflict: characterSources?.main?.conflict === true,
          helpId: mainSkillSource ? "main-skill-source" : undefined,
        }),
        type: (value: string) => update((previous) => typeMainSkill(previous, value)),
        select: (value: string) => apply(commitMainSkill(state, value, plannerData)),
        leave: mainSkillDraft === null ? undefined : () => apply(commitMainSkill(state, mainSkillDraft, plannerData)),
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
      requirement: equipment.requirement ? { skill: mainSkill, weapon: equipment.requirement } : undefined,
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
      options: availableMechanics.menu,
      searchOptions: availableMechanics.search,
      descriptions: mechanicDescriptions,
      suggestions: suggested.map(({ name, key }) => ({
        name,
        /** The place of the selected preference, or -1. */
        index: selectedKeys.findIndex((keys) => sameMechanic(keys, key)),
      })),
      rows: preferences.map(({ mechanic, weight }, index) => ({
        mechanic,
        weight,
        message: duplicates.has(index)
          ? "Already selected above. Change its weight instead or remove this entry."
          : issue(`preferences[${index}].mechanic`),
        withoutEffect: withoutEffect.has(mechanic),
      })),
      type: (value: string) => apply(typeMechanic(value)),
      add: (name: string, from: "manual" | "skill" = "manual") =>
        apply(addPreference(state, name, from, selectedKeys, data)),
      setWeight: (index: number, value: string) => apply(setPreferenceWeight(state, index, value)),
      remove: (index: number) => apply(removePreference(state, index)),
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
