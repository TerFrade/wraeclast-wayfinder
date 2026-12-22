import { StrictMode, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Check, Plus, X, TriangleAlert, CircleAlert, Info } from "lucide-react";
import { WEIGHT_LEVELS, type IntentError } from "../../data/src/intent/schema.js";
import { readPreviewData, type PreviewData } from "../../data/src/preview/browser.js";
import { OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { isTriggeredSkill, skillSourceWays } from "../../data/src/rank/needs.js";
import { ascendancyOptions, initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import {
  chooseSourceMessage,
  disabledReasonId,
  liveBlockers,
  GGG_NOTICE,
  mainSkillIssue,
  offHandUnavailable,
} from "./feedback.js";
import { Picker } from "./picker.js";
import {
  additionalSkillDescriptions,
  additionalWeaponCheck,
  describePreferenceMatch,
  orderAdditionalSkills,
  preferenceMatchLabels,
  resolveAdditionalOption,
  scoreAdditionalSkills,
  TEXT_MATCH_NOTE,
} from "./additional-skills.js";
import {
  duplicatePreferences,
  duplicateSkill,
  reconcileSkillChoices,
  mainSkillConflicts,
  mainSkillOptions,
  mechanicKey,
  mechanicMatchText,
  mechanicSearch,
  mechanicsWithoutEffect,
  NO_EFFECT_MESSAGE,
  previewAllSkills,
  sameMechanic,
  sameSkill,
  skillMenus,
  skillSuggestions,
  suggestionList,
} from "./suggestions.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { mapIntent } from "../../data/src/intent/map.js";
import { blockingMessages, Preview, type PreviewResult } from "./preview.js";
import { Alert, AlertDescription, Badge, Button, Chip, ListRow, Notice } from "./ui.js";
import { ChoiceSelect } from "./select-controls.js";
import "./styles.css";

const NO_MENUS: ReturnType<typeof skillMenus> = {
  mainSkillIds: new Set(),
  labels: new Map(),
  main: [],
  additional: [],
};

type DataState = { status: "loading" | "unavailable" } | { status: "ready"; data: PreviewData };
type Submission =
  | { status: "initial" | "edited" }
  | { status: "invalid"; errors: IntentError[] }
  | { status: "ready"; result: PreviewResult };

const fieldsetClass = "min-w-0 space-y-4 p-0";
const legendClass = "mb-3 font-display text-[22px] leading-7 font-bold";
const choiceRowClass =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 max-[399px]:py-2";
const choiceSelectClass = "whitespace-nowrap";
const choiceRemoveClass = "size-8 min-h-0 shrink-0 p-0";

function ChoiceHeaders({ name, control }: { name: string; control: string }) {
  return (
    <div
      aria-hidden="true"
      className={`${choiceRowClass} text-[13px] font-medium text-muted-foreground max-[399px]:hidden`}
    >
      <span>{name}</span>
      <span className="w-[8.5rem] pr-3 text-right">{control}</span>
      <span className="size-8" />
    </div>
  );
}

function Field({
  label,
  id,
  message,
  notice,
  children,
  compact,
}: {
  label: string;
  id: string;
  message?: string;
  notice?: string;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="space-y-2">
      <label className={compact ? "sr-only" : "block text-sm font-medium"} htmlFor={id}>
        {label}
      </label>
      {children}
      {message && (
        <p id={`${id}-message`} role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">
          {message}
        </p>
      )}
      {notice && (
        <p id={`${id}-notice`} role="status" className="text-[13px] text-warning">
          {notice}
        </p>
      )}
    </div>
  );
}

export function App() {
  const [snapshot, setSnapshot] = useState<DataState>({ status: "loading" });
  const [choices, setChoices] = useState(initialChoices);
  const [submission, setSubmission] = useState<Submission>({ status: "initial" });
  const [mechanicDraft, setMechanicDraft] = useState("");
  const [draftError, setDraftError] = useState("");
  const [skillDraft, setSkillDraft] = useState("");
  const [skillError, setSkillError] = useState("");
  const [mainSkillError, setMainSkillError] = useState("");
  const [mainSkillDraft, setMainSkillDraft] = useState<string | null>(null);
  const [classNotice, setClassNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function loadData() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}build/preview-data.json`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Snapshot request failed (${response.status})`);
        const data = readPreviewData(await response.json());
        if (!controller.signal.aborted) setSnapshot({ status: "ready", data });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ status: "unavailable" });
      }
    }
    void loadData();
    return () => controller.abort();
  }, []);

  function change<K extends keyof BuildChoices>(key: K, value: BuildChoices[K]) {
    setChoices((previous) => ({ ...previous, [key]: value }));
    if (key === "mainSkill" || key === "additionalSkills") {
      setSkillError("");
      setMainSkillError("");
    }
    setSubmission((previous) => (previous.status === "initial" ? previous : { status: "edited" }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (snapshot.status !== "ready" || disabledReason !== undefined) return;
    if (skillDraft.trim()) {
      setSkillError("Add this skill or clear the field before previewing.");
      document.getElementById("additional-skill")?.focus();
      return;
    }
    const submittedChoices = mainSkillDraft === null ? choices : commitMainSkill(mainSkillDraft);
    const intent = toBuildIntent(submittedChoices);
    const mapped = mapIntent(intent, snapshot.data.objects, undefined, snapshot.data.modifiers, { mainSkillIds });
    const repeated = duplicateSkill([
      mapped.hard.mainSkill,
      ...mapped.hard.requiredSkills,
      ...mapped.inspiration.skills,
    ]);
    if (repeated !== undefined) {
      setSkillError(`${repeated.requestedName} is selected more than once. Remove or change the duplicate.`);
      document.getElementById("additional-skill")?.focus();
      return;
    }
    if (mechanicDraft.trim()) {
      setDraftError("Add this mechanic or clear the field before previewing.");
      document.getElementById("mechanic-draft")?.focus();
      return;
    }
    const duplicate = duplicatePreferences(
      submittedChoices.preferences.map((preference) => preference.mechanic),
      snapshot.data,
    )
      .keys()
      .next().value;
    if (duplicate !== undefined) {
      document.getElementById(`preference-${duplicate}-weight`)?.focus();
      return;
    }
    const result = previewAllSkills(intent, snapshot.data);
    setSubmission(result.ok ? { status: "ready", result } : { status: "invalid", errors: result.errors });
  }

  function issueFor(path: string): string | undefined {
    if (submission.status === "invalid") return submission.errors.find((error) => error.path === path)?.message;
    if (submission.status !== "ready") return undefined;
    const { mapped } = submission.result;
    if (path === "target.mainSkill.requestedName") {
      return mainSkillIssue(
        submission.result,
        snapshot.status === "ready" ? snapshot.data.rules.weaponRequirements : undefined,
      );
    }
    const entry = mapped.report.find((item) => item.blocking && item.path === path);
    if (entry !== undefined) return entry.reason ?? entry.note ?? "Review this choice.";
    if (path === "weapon.requestedName" && mapped.hard.equipmentPair?.state === "conflict")
      return mapped.hard.equipmentPair.message ?? "These items cannot be used together.";
  }

  function commitRequiredSkillChoices(next: BuildChoices, mainSkillChanged = false) {
    const { choices: updated, notice } =
      data === undefined
        ? { choices: next, notice: "" }
        : reconcileSkillChoices(next, data, mainSkillIds, mainSkillChanged);
    setChoices(updated);
    setSkillError("");
    setMainSkillError("");
    setSubmission((previous) => (previous.status === "initial" ? previous : { status: "edited" }));
    setClassNotice(notice);
    return updated;
  }

  /** A label or a plain name with one record selects that record. Another text stays a name without a selection. */
  function mainSkillChoice(value: string): Pick<BuildChoices, "mainSkill" | "mainSkillSelection"> {
    const option = resolveAdditionalOption(value, mainEntries);
    return option === undefined || data === undefined
      ? { mainSkill: value, mainSkillSelection: undefined }
      : {
          mainSkill: option.skill.displayName,
          mainSkillSelection: { recordId: option.skill.id, snapshotId: data.snapshotId },
        };
  }

  function commitMainSkill(value: string) {
    setMainSkillDraft(null);
    const chosen = mainSkillChoice(value);
    if (
      chosen.mainSkill === choices.mainSkill &&
      chosen.mainSkillSelection?.recordId === choices.mainSkillSelection?.recordId
    )
      return choices;
    const next = { ...choices, ...chosen };
    if (data !== undefined && mainSkillConflicts(chosen.mainSkill, choices, data, chosen.mainSkillSelection)) {
      const updated = commitRequiredSkillChoices(next);
      setMainSkillError(`${value.trim()} is already an additional skill. Remove it there first.`);
      return updated;
    }
    return commitRequiredSkillChoices(next, true);
  }

  function nameField(
    key: "mainSkill" | "weapon" | "offHand",
    label: string,
    path: string,
    suggestions: string[],
    unavailable = false,
    dividerBefore?: string,
  ) {
    const editingMainSkill = key === "mainSkill" && mainSkillDraft !== null;
    const source = key === "mainSkill" && !editingMainSkill ? mainOptions?.descriptions.get(mainSkillText) : undefined;
    const conflict = key === equipmentField ? equipmentConflict : undefined;
    const localIssue = equipmentConflict && (key === "mainSkill" || key === "weapon") ? undefined : issueFor(path);
    const sourceNeeded =
      key === "mainSkill" && live.sourceNeeded ? chooseSourceMessage(choices.mainSkill.trim()) : undefined;
    const draftDuplicate =
      editingMainSkill && blockedMainSkillNames.has(mainSkillDraft.trim().toLowerCase())
        ? `${mainSkillDraft.trim()} is already an additional skill. Remove it there first.`
        : undefined;
    const sourceConflict =
      key === "mainSkill" && characterSources?.main?.conflict ? characterSources.main.message : undefined;
    const message =
      (editingMainSkill
        ? draftDuplicate
        : (key === "mainSkill" ? mainSkillError : "") || sourceNeeded || conflict || localIssue) || undefined;
    const notice = key === equipmentField && !message ? equipmentNotice : undefined;
    const descriptions = message
      ? `${key}-message`
      : sourceConflict
        ? "character-conflict"
        : notice
          ? `${key}-notice`
          : unavailable
            ? "off-hand-help"
            : source
              ? "main-skill-source"
              : "";
    return (
      <Field label={label} id={key} message={message} notice={notice}>
        <Picker
          id={key}
          value={editingMainSkill ? mainSkillDraft : key === "mainSkill" ? mainSkillText : choices[key]}
          onChange={(value) => {
            if (key === "mainSkill") {
              setMainSkillDraft(value);
              setSubmission((previous) =>
                previous.status === "initial" || previous.status === "edited" ? previous : { status: "edited" },
              );
            } else change(key, value);
          }}
          options={suggestions}
          dividerBefore={dividerBefore}
          descriptions={key === "mainSkill" ? mainOptions?.descriptions : undefined}
          onSelect={key === "mainSkill" ? commitMainSkill : undefined}
          onBlur={editingMainSkill ? () => commitMainSkill(mainSkillDraft) : undefined}
          disabled={unavailable}
          placeholder={
            unavailable && !choices[key]
              ? "Unavailable"
              : key === "mainSkill"
                ? "Search skills"
                : key === "weapon"
                  ? "Search main-hand weapons"
                  : "Search off-hand items"
          }
          invalid={message !== undefined || Boolean(sourceConflict)}
          describedBy={descriptions || undefined}
        />
        {!message && !sourceConflict && !notice && !unavailable && source && (
          <p id="main-skill-source" className="text-[13px] text-muted-foreground">
            {source}
          </p>
        )}
        {!message && !notice && unavailable && (
          <p id="off-hand-help" className="text-[13px] text-muted-foreground">
            This main-hand weapon leaves no off-hand slot for the available items.
          </p>
        )}
        {unavailable && choices.offHand !== "" && (
          <Button type="button" variant="outline" onClick={() => change("offHand", "")}>
            Clear off-hand choice
          </Button>
        )}
      </Field>
    );
  }

  let status = "Choose your inputs, then preview skills.";
  if (snapshot.status === "loading") status = "Loading the game data snapshot.";
  else if (snapshot.status === "unavailable")
    status = "Game data unavailable. Prepare the local snapshot and reload this page.";
  else if (submission.status === "edited") status = "Choices changed. Update preview.";
  else if (submission.status === "invalid") status = "Some choices need attention. Check the highlighted fields.";
  else if (submission.status === "ready") {
    const { total, message } = suggestionList(submission.result.ranking);
    status =
      blockingMessages(submission.result).length > 0
        ? "Preview blocked. Review the conflicts."
        : (message ?? (total === 1 ? "1 skill matches your preferences." : `${total} skills match your preferences.`));
  }

  const data = snapshot.status === "ready" ? snapshot.data : undefined;
  const noOffHand = offHandUnavailable(choices.weapon, data?.objects.weaponTypes ?? []);
  const {
    mainSkillIds,
    labels: skillLabels,
    main: mainEntries,
    additional: additionalOptions,
  } = useMemo(() => (data === undefined ? NO_MENUS : skillMenus(data)), [data]);
  const mainSkillText = skillLabels.get(choices.mainSkillSelection?.recordId ?? "") ?? choices.mainSkill;
  const {
    mainSkill: mainSkillName,
    mainSkillSelection,
    weapon,
    offHand,
    additionalSkills,
    characterClass,
    ascendancy,
  } = choices;
  const blockedMainSkillNames = useMemo(() => {
    if (data === undefined) return new Set<string>();
    const names = new Set(additionalSkills.map((skill) => skill.name.trim().toLowerCase()));
    const entries = mainEntries.filter(
      ({ skill }) =>
        names.has(skill.displayName.toLowerCase()) &&
        mainSkillConflicts(skill.displayName, { additionalSkills }, data, {
          recordId: skill.id,
          snapshotId: data.snapshotId,
        }),
    );
    return new Set([
      ...[...names].filter((name) => mainSkillConflicts(name, { additionalSkills }, data)),
      ...entries.map(({ label }) => label.toLowerCase()),
    ]);
  }, [additionalSkills, data, mainEntries]);
  const mainOptions = useMemo(
    () => data && mainSkillOptions(mainEntries, data, choices.ascendancy, blockedMainSkillNames),
    [data, mainEntries, choices.ascendancy, blockedMainSkillNames],
  );
  const ascendancies = ascendancyOptions(choices.characterClass, data?.objects.ascendancies ?? []);
  const mapped = useMemo(() => {
    if (data === undefined) return undefined;
    return mapIntent(
      toBuildIntent({
        ...initialChoices,
        mainSkill: mainSkillName,
        mainSkillSelection,
        weapon,
        offHand,
        additionalSkills,
        characterClass,
        ascendancy,
      }),
      data.objects,
      undefined,
      data.modifiers,
      { mainSkillIds },
    );
  }, [
    mainSkillName,
    mainSkillSelection,
    weapon,
    offHand,
    additionalSkills,
    characterClass,
    ascendancy,
    data,
    mainSkillIds,
  ]);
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
    () => (data === undefined ? [] : skillSuggestions(selectedSkills, data)),
    [selectedSkills, data],
  );
  const filters = useMemo(() => (data === undefined ? undefined : makeFilters(data.objects, data.rules)), [data]);
  const mainSkill = mapped && filters?.lockedSkill(mapped.hard.mainSkill);
  const weaponRequirement = mainSkill && data?.rules.weaponRequirements.get(mainSkill.id);
  const weaponTypes = (data?.objects.weaponTypes ?? []).filter(({ inGame }) => inGame.state !== "not-in-game");
  const weaponNames = weaponTypes.map(({ id, name }) => name ?? id);
  const preferred = new Set(
    weaponTypes
      .filter(({ id }) => {
        const answer = mainSkill && filters?.answerOf(mainSkill, id, null, null);
        return (
          answer?.state === "usable" &&
          answer.pair === undefined &&
          (answer.source === "gem-text" || answer.source === "pob" || answer.source === "base-item")
        );
      })
      .map(({ id, name }) => name ?? id),
  );
  const otherWeapons = weaponNames.filter((name) => !preferred.has(name));
  const pair = mapped?.hard.equipmentPair ?? null;
  const mainWeaponId = mapped?.hard.weapon.resolvedId ?? null;
  const offHandId = mapped?.hard.offHand?.resolvedId ?? null;
  const equipmentField = offHandId === null ? "weapon" : "offHand";
  const answer =
    mainSkill && (!choices.offHand.trim() || offHandId !== null)
      ? filters?.lockedAnswerOf(mainSkill, mainWeaponId, offHandId, pair)
      : undefined;
  const hollowPalm =
    mainSkill && !choices.offHand.trim() && filters?.mayUseHollowPalm(mainSkill, mainWeaponId, offHandId);
  const equipmentConflict =
    pair?.state === "conflict"
      ? `Equipment conflict. ${pair.message ?? "These items cannot be used together."}`
      : answer?.state === "not-usable" && pair?.state !== "warning" && mainSkill
        ? `Equipment conflict. ${mainSkill.displayName} cannot use the selected equipment under the current weapon rules.${weaponRequirement ? ` Requires ${weaponRequirement}.` : ""}`
        : undefined;
  const equipmentNotice =
    pair?.state === "warning"
      ? (pair.message ?? "Equipment compatibility is uncertain.")
      : hollowPalm
        ? "Unarmed use may be possible with Hollow Palm Technique and both hand slots empty. This preview does not check passive allocation."
        : answer?.state === "unknown"
          ? "Skill compatibility is uncertain with this equipment. The preview does not check passive, ascendancy or gear effects."
          : undefined;
  const disabledReason = disabledReasonId({
    ready: data !== undefined,
    characterConflict: Boolean(characterSources?.blocking.length),
    equipmentConflictField: equipmentConflict === undefined ? undefined : equipmentField,
    live,
  });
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
            choices.preferences.map((preference) => preference.mechanic),
            data,
          ),
    [choices.preferences, data],
  );
  const variantNames = useMemo(
    () =>
      new Set(
        (data?.objects.skills ?? [])
          .filter(
            (skill) => data?.hiddenSkillVariants.has(skill.id) && data.rules.itemSources.get(skill.id)?.uniqueModifier,
          )
          .map((skill) => skill.displayName),
      ),
    [data],
  );
  const duplicates = useMemo(
    () =>
      data === undefined
        ? new Map<number, number>()
        : duplicatePreferences(
            choices.preferences.map((preference) => preference.mechanic),
            data,
          ),
    [choices.preferences, data],
  );
  const selectedKeys = useMemo(
    () => (data === undefined ? [] : choices.preferences.map((preference) => mechanicKey(preference.mechanic, data))),
    [choices.preferences, data],
  );
  const suggestedOptions = useMemo(
    () => (data === undefined ? [] : suggested.map((name) => ({ name, key: mechanicKey(name, data) }))),
    [suggested, data],
  );
  const availableMechanics = useMemo(() => {
    const available = (items: typeof mechanics.search) =>
      items
        .filter(
          ({ key }) =>
            !selectedKeys.some(
              (selected, index) => choices.preferences[index]?.source !== "skill" && sameMechanic(selected, key),
            ),
        )
        .map(({ name }) => name);
    return { menu: available(mechanics.menu), search: available(mechanics.search) };
  }, [mechanics, selectedKeys, choices.preferences]);
  const scoring = useMemo(
    () => (data ? scoreAdditionalSkills(data, choices.preferences) : { rows: new Map(), unscored: [] }),
    [data, choices.preferences],
  );
  const skillScores = scoring.rows;
  const additionalChecks = useMemo(
    () =>
      new Map(
        additionalOptions.map(({ skill, label }) => {
          const equipmentPending = Boolean(
            (choices.weapon.trim() && mainWeaponId === null) || (choices.offHand.trim() && offHandId === null),
          );
          return [
            label,
            data && filters
              ? additionalWeaponCheck(skill, data, filters, mainWeaponId, offHandId, pair, equipmentPending)
              : { unavailable: false, reason: undefined },
          ] as const;
        }),
      ),
    [additionalOptions, filters, mainWeaponId, offHandId, pair, choices.weapon, choices.offHand, data],
  );
  const orderedAdditional = useMemo(
    () => orderAdditionalSkills(additionalOptions, selectedSkillIds, skillScores),
    [additionalOptions, selectedSkillIds, skillScores],
  );
  const availableAdditionalSkills = useMemo(() => orderedAdditional.map(({ label }) => label), [orderedAdditional]);
  const additionalDetails = useMemo(
    () =>
      new Map(
        orderedAdditional.map(({ skill, label }) => {
          const row = skillScores.get(skill.id);
          return [
            label,
            {
              score: row?.score ?? null,
              matches: preferenceMatchLabels(row?.matches ?? []),
              descriptions: additionalSkillDescriptions(skill),
              reason: additionalChecks.get(label)?.reason,
            },
          ] as const;
        }),
      ),
    [orderedAdditional, skillScores, additionalChecks],
  );
  const unavailableAdditional = useMemo(
    () => new Set([...additionalChecks].filter(([, check]) => check.unavailable).map(([label]) => label)),
    [additionalChecks],
  );
  function addPreference(name: string, source: "manual" | "skill" = "manual") {
    const trimmed = name.trim();
    if (!trimmed) {
      setDraftError("Choose a mechanic first.");
      return;
    }
    if (data === undefined) return;
    const draftKey = mechanicKey(trimmed, data);
    const index = selectedKeys.findIndex((keys) => sameMechanic(keys, draftKey));
    if (index >= 0 && source === "manual" && choices.preferences[index]?.source === "skill") {
      change(
        "preferences",
        choices.preferences.map((preference, current) =>
          current === index ? { ...preference, source: "manual" } : preference,
        ),
      );
    } else if (index >= 0) {
      setDraftError("Already selected. Change its weight in the list below.");
      return;
    } else change("preferences", [...choices.preferences, { mechanic: trimmed, weight: "medium", source }]);
    setMechanicDraft("");
    setDraftError("");
  }
  function addSkill(value: string) {
    const selected = resolveAdditionalOption(value, additionalOptions);
    if (
      !selected &&
      additionalOptions.filter(({ skill }) => skill.displayName.toLowerCase() === value.trim().toLowerCase()).length > 1
    ) {
      setSkillError("Choose a specific skill source from the list.");
      return;
    }
    if (selected && unavailableAdditional.has(selected.label)) {
      setSkillError(additionalChecks.get(selected.label)?.reason ?? "Weapon compatibility needs checking.");
      return;
    }
    const name = selected?.skill.displayName ?? value.trim();
    if (!name) {
      setSkillError("Choose a skill first.");
      return;
    }
    const selection =
      selected !== undefined && data !== undefined
        ? { recordId: selected.skill.id, snapshotId: data.snapshotId }
        : undefined;
    if (data !== undefined) {
      const next = { name, mode: "required" as const, ...(selection === undefined ? {} : { selection }) };
      const mapped = mapIntent(
        toBuildIntent({
          ...initialChoices,
          ...(mainSkillDraft === null
            ? { mainSkill: choices.mainSkill, mainSkillSelection: choices.mainSkillSelection }
            : mainSkillChoice(mainSkillDraft)),
          additionalSkills: [...choices.additionalSkills, next],
        }),
        data.objects,
        undefined,
        data.modifiers,
        { mainSkillIds },
      );
      const added = mapped.hard.requiredSkills.at(-1);
      const resolvedOption =
        added?.resolvedId === null || added?.resolvedId === undefined
          ? undefined
          : additionalOptions.find(({ skill }) => skill.id === added.resolvedId);
      if (resolvedOption && unavailableAdditional.has(resolvedOption.label)) {
        setSkillError(additionalChecks.get(resolvedOption.label)?.reason ?? "Weapon compatibility needs checking.");
        return;
      }
      const others = [mapped.hard.mainSkill, ...mapped.hard.requiredSkills.slice(0, -1), ...mapped.inspiration.skills];
      if (added && others.some((item) => sameSkill(item, added))) {
        setSkillError(`${name} is already selected.`);
        setSkillDraft("");
        return;
      }
    }
    commitRequiredSkillChoices({
      ...choices,
      additionalSkills: [
        ...choices.additionalSkills,
        { name, mode: "required", ...(selection === undefined ? {} : { selection }) },
      ],
    });
    setSkillDraft("");
  }
  return (
    <main className="mx-auto max-w-[68rem] px-5 py-16">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 pb-5 sm:mb-8">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Wraeclast Wayfinder</p>
          <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Build planner</h1>
        </div>
        {data !== undefined && (
          <details className="max-w-full text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
            <summary className="cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden">
              Patch {data.objects.patch}
              {data.objects.hasUnverifiedPatch && (
                <Badge tone="warning" className="ml-2">
                  <TriangleAlert className="size-4" aria-hidden="true" />
                  UNVERIFIED PATCH
                </Badge>
              )}
            </summary>
            <p className="mt-2">Snapshot {data.snapshotId}</p>
          </details>
        )}
      </header>

      <form
        id="build-choices"
        aria-label="Build choices"
        onSubmit={submit}
        className="@container relative overflow-hidden rounded-lg bg-card p-6 text-card-foreground shadow-card before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-primary md:p-8"
      >
        {disabledReason === "live-conflict" && (
          <Notice id="live-conflict" role="alert" tone="danger" className="mb-6">
            <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
            <span>{live.notice}</span>
          </Notice>
        )}
        {classNotice && !live.blocked && !characterSources?.blocking.length && (
          <Notice role="status" className="mb-6">
            <Info className="size-5 shrink-0" aria-hidden="true" />
            <span>{classNotice}</span>
          </Notice>
        )}
        {characterSources && characterSources.blocking.length > 0 && (
          <Notice id="character-conflict" role="alert" tone="danger" className="mb-6">
            <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                {characterSources.common.length === 0 ? characterSources.blocking.at(-1) : characterSources.blocking[0]}
              </p>
              {characterSources.common.map((source) => (
                <Button
                  key={source.ascendancy}
                  type="button"
                  variant="secondary"
                  className="h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left"
                  onClick={() => {
                    setChoices((previous) => ({
                      ...previous,
                      ...source,
                      inferredCharacter: { characterClass: false, ascendancy: false },
                    }));
                    setClassNotice(`Switched to ${source.characterClass} / ${source.ascendancy}`);
                    setSubmission({ status: "edited" });
                  }}
                >
                  Switch to {source.characterClass} / {source.ascendancy}
                </Button>
              ))}
            </div>
          </Notice>
        )}
        <div className="grid min-w-0 gap-x-8 gap-y-6 @min-[46rem]:grid-cols-2">
          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>Character</legend>
            <fieldset aria-describedby="acquisition-help" className="space-y-2">
              <legend className="text-sm font-medium">Play mode</legend>
              <div className="inline-flex max-w-full rounded-md border border-input bg-field p-0.5">
                {(
                  [
                    { value: "ssf", label: "SSF" },
                    { value: "trade", label: "Trade" },
                  ] as const
                ).map(({ value, label }) => (
                  <label key={value} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="acquisition"
                      value={value}
                      checked={choices.acquisitionMode === value}
                      onChange={() => change("acquisitionMode", value)}
                    />
                    <span className="flex min-h-8 items-center justify-center rounded-sm px-4 text-center text-sm text-muted-foreground peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                      {label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Class" id="character-class">
              <Picker
                id="character-class"
                describedBy="character-class-help"
                selectOnly
                value={choices.characterClass || "Let the engine decide"}
                options={["Let the engine decide", ...(data?.objects.classes.map((item) => item.name) ?? [])]}
                onChange={(selected) => {
                  const value = selected === "Let the engine decide" ? "" : selected;
                  const asc = data?.objects.ascendancies.find((item) => item.name === choices.ascendancy);
                  const reset = asc !== undefined && asc.className !== value;
                  setChoices((previous) => ({
                    ...previous,
                    characterClass: value,
                    ascendancy: reset ? "" : previous.ascendancy,
                    inferredCharacter: {
                      characterClass: false,
                      ascendancy: reset ? false : previous.inferredCharacter.ascendancy,
                    },
                  }));
                  setClassNotice(reset ? "Ascendancy cleared because the class choice changed." : "");
                  setSubmission({ status: "edited" });
                }}
              />
              <p id="character-class-help" className="text-[13px] text-muted-foreground">
                Class availability is unverified for this patch.
              </p>
            </Field>
            <Field label="Ascendancy" id="ascendancy">
              <Picker
                id="ascendancy"
                selectOnly
                value={choices.ascendancy || "Let the engine decide"}
                options={ascendancies.options}
                dividerBefore={ascendancies.dividerBefore}
                onChange={(selected) => {
                  const value = selected === "Let the engine decide" ? "" : selected;
                  const asc = data?.objects.ascendancies.find((item) => item.name === value);
                  setChoices((previous) => ({
                    ...previous,
                    ascendancy: value,
                    characterClass: asc?.className ?? previous.characterClass,
                    inferredCharacter: {
                      characterClass: asc?.className ? false : previous.inferredCharacter.characterClass,
                      ascendancy: false,
                    },
                  }));
                  setClassNotice("");
                  setSubmission({ status: "edited" });
                }}
              />
            </Field>
            <p id="acquisition-help" className="text-[13px] text-muted-foreground">
              Play mode is saved for the campaign guide.
            </p>
          </fieldset>

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>Skills & Equipment</legend>
            {nameField(
              "mainSkill",
              "Main Skill Focus",
              "target.mainSkill.requestedName",
              mainOptions?.options ?? [],
              false,
              mainOptions?.dividerBefore,
            )}
            {nameField(
              "weapon",
              "Main-hand weapon",
              "weapon.requestedName",
              [...preferred, ...new Set(otherWeapons)],
              false,
              preferred.size > 0 ? otherWeapons[0] : undefined,
            )}
            {weaponRequirement && !equipmentConflict && !hollowPalm && (
              <p className="text-[13px] text-muted-foreground">
                {choices.mainSkill} requires {weaponRequirement}.
              </p>
            )}
            {nameField(
              "offHand",
              "Off-hand item",
              "offHand.requestedName",
              [...new Set([...weaponNames, ...OFF_HAND_ITEM_IDS])],
              noOffHand,
            )}
            <p className="text-[13px] text-muted-foreground">Leave any choice blank to keep it open.</p>
          </fieldset>

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>Preferences</legend>
            <p className="text-[13px] text-muted-foreground">
              Skill scores add the points for matched preferences: High 4, Medium 2, Low 1. A score is a preference
              match, not a measure of build strength.
            </p>
            <Field label="Add a mechanic" id="mechanic-draft" message={draftError || undefined}>
              <Picker
                id="mechanic-draft"
                value={mechanicDraft}
                disabled={data === undefined}
                options={availableMechanics.menu}
                searchOptions={availableMechanics.search}
                descriptions={mechanicDescriptions}
                placeholder="Search mechanics"
                invalid={Boolean(draftError)}
                describedBy={draftError ? "mechanic-draft-message" : "mechanic-help"}
                onSelect={addPreference}
                onEnter={() => addPreference(mechanicDraft)}
                onChange={(value) => {
                  setMechanicDraft(value);
                  setDraftError("");
                }}
              />
              {!draftError && (
                <p id="mechanic-help" className="text-[13px] text-muted-foreground">
                  Select a suggestion or press Enter to add your own.
                </p>
              )}
            </Field>
            <p className="text-[13px] text-muted-foreground">Favour a mechanic, for example Attack speed.</p>
            {suggested.length > 0 && (
              <div>
                <p className="mb-2 text-sm">Suggested from your selected skills</p>
                <div className="flex flex-wrap gap-2">
                  {suggestedOptions.map(({ name, key }) => {
                    const index = selectedKeys.findIndex((keys) => sameMechanic(keys, key));
                    const selected = index >= 0;
                    return (
                      <Chip
                        key={name}
                        selected={selected}
                        onClick={() =>
                          selected
                            ? change(
                                "preferences",
                                choices.preferences.filter((_, current) => current !== index),
                              )
                            : addPreference(name, "skill")
                        }
                      >
                        {selected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                        {name}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            )}
            {choices.preferences.length > 0 && (
              <div aria-label="Selected preferences">
                <ChoiceHeaders name="Mechanic" control="Weight" />
                {choices.preferences.map((preference, index) => {
                  const id = `preference-${index}`;
                  const duplicate = duplicates.get(index);
                  const message =
                    duplicate === undefined
                      ? issueFor(`preferences[${index}].mechanic`)
                      : `Already selected above. Change its weight instead or remove this entry.`;
                  const update = (next: typeof preference) =>
                    change(
                      "preferences",
                      choices.preferences.map((previous, current) => (current === index ? next : previous)),
                    );
                  return (
                    <ListRow key={index} className={choiceRowClass}>
                      <div id={id} className="min-w-0 text-sm [overflow-wrap:anywhere] max-[399px]:col-span-2">
                        <span className="font-medium text-foreground">{preference.mechanic}</span>
                        {message ? (
                          <p className="text-destructive">{message}</p>
                        ) : (
                          withoutEffect.has(preference.mechanic) && <p className="text-warning">{NO_EFFECT_MESSAGE}</p>
                        )}
                      </div>
                      <Field compact label={`Weight for ${preference.mechanic}`} id={`${id}-weight`}>
                        <ChoiceSelect
                          compact
                          id={`${id}-weight`}
                          className={choiceSelectClass}
                          value={preference.weight}
                          options={WEIGHT_LEVELS.map((level) => ({
                            value: level,
                            label: `${level[0]?.toUpperCase()}${level.slice(1)}`,
                          }))}
                          onChange={(value) => {
                            const weight = WEIGHT_LEVELS.find((level) => level === value);
                            if (weight !== undefined) update({ ...preference, weight });
                          }}
                        />
                      </Field>
                      <Button
                        type="button"
                        variant="remove"
                        className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                        aria-label={`Remove ${preference.mechanic}`}
                        onClick={() =>
                          change(
                            "preferences",
                            choices.preferences.filter((_, current) => current !== index),
                          )
                        }
                      >
                        <X size={16} aria-hidden="true" />
                      </Button>
                    </ListRow>
                  );
                })}
              </div>
            )}
          </fieldset>

          <fieldset className={fieldsetClass}>
            <legend className={legendClass}>Additional skills</legend>
            <Field label="Add a skill" id="additional-skill" message={skillError || undefined}>
              <Picker
                id="additional-skill"
                value={skillDraft}
                options={availableAdditionalSkills}
                matchDetails={additionalDetails}
                unavailable={unavailableAdditional}
                placeholder="Search skills"
                invalid={Boolean(skillError)}
                describedBy={skillError ? "additional-skill-message" : "additional-skill-help"}
                onSelect={addSkill}
                onEnter={() => addSkill(skillDraft)}
                onChange={(value) => {
                  setSkillDraft(value);
                  setSkillError("");
                }}
              />
              {!skillError && (
                <p id="additional-skill-help" className="text-[13px] text-muted-foreground">
                  Pick a skill, or press Enter to add your own. {TEXT_MATCH_NOTE} Scores do not confirm compatibility or
                  build viability.
                </p>
              )}
            </Field>
            {scoring.unscored.length > 0 && (
              <p role="status" className="text-[13px] text-warning">
                Not included in preference scores: {scoring.unscored.join(", ")}.
              </p>
            )}

            {choices.additionalSkills.length > 0 && (
              <div>
                <ChoiceHeaders name="Skill" control="Role" />
                {choices.additionalSkills.map((skill, index) => {
                  const roleIndex = choices.additionalSkills
                    .slice(0, index)
                    .filter((item) => item.mode === skill.mode).length;
                  const requirement =
                    skill.mode === "required"
                      ? characterSources?.required[roleIndex]
                      : characterSources?.interested[roleIndex];
                  const resolved =
                    skill.mode === "required"
                      ? mapped?.hard.requiredSkills[roleIndex]
                      : mapped?.inspiration.skills[roleIndex];
                  const selected = data?.objects.skills.find((item) => item.id === resolved?.resolvedId);
                  const label = selected ? (skillLabels.get(selected.id) ?? skill.name) : skill.name;
                  const source = label.startsWith(`${skill.name} · `) ? label.slice(skill.name.length + 3) : null;
                  const check = additionalChecks.get(label);
                  const match = selected ? skillScores.get(selected.id) : undefined;
                  const sources =
                    selected && data
                      ? skillSourceWays(
                          selected,
                          {
                            grants: data.rules.itemGrants,
                            links: data.rules.ascendancyLinks,
                            sources: data.rules.itemSources,
                          },
                          data.uncutGemSources,
                        )
                      : [];
                  return (
                    <ListRow key={index} className={choiceRowClass}>
                      <div className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere] max-[399px]:col-span-2">
                        <span className="text-sm font-medium text-foreground">{skill.name}</span>
                        {source && (
                          <span className="max-w-full rounded-full bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
                            {source}
                          </span>
                        )}
                        {selected && isTriggeredSkill(selected) && (
                          <span className="max-w-full rounded-full bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
                            Triggered
                          </span>
                        )}
                        {requirement && (
                          <p
                            className={`w-full text-[13px] ${requirement.conflict ? (skill.mode === "required" ? "text-destructive" : "text-warning") : "text-muted-foreground"}`}
                            role={requirement.conflict && skill.mode === "required" ? "alert" : undefined}
                          >
                            {requirement.message}
                          </p>
                        )}
                        {check?.reason && <p className="w-full text-[13px] text-warning">{check.reason}</p>}
                        <details className="w-full text-[13px] text-muted-foreground">
                          <summary className="cursor-pointer">Skill details</summary>
                          <p>
                            {match?.score == null
                              ? "Preference score unavailable."
                              : `Preference match: ${match.score} points.`}
                          </p>
                          {match && match.matches.length > 0 && (
                            <p>{match.matches.map(describePreferenceMatch).join(", ")}</p>
                          )}
                          <p>Sources: {sources.length > 0 ? sources.join(", ") : "unknown"}.</p>
                        </details>
                      </div>
                      <Field compact label={`Role for ${skill.name}, entry ${index + 1}`} id={`skill-mode-${index}`}>
                        <ChoiceSelect
                          compact
                          id={`skill-mode-${index}`}
                          className={choiceSelectClass}
                          value={skill.mode}
                          options={[
                            { value: "required", label: "Must use" },
                            { value: "interested", label: "Interested in" },
                          ]}
                          onChange={(value) => {
                            const mode: BuildChoices["additionalSkills"][number]["mode"] =
                              value === "interested" ? "interested" : "required";
                            const additionalSkills = choices.additionalSkills.map((item, i) =>
                              i === index ? { ...item, mode } : item,
                            );
                            commitRequiredSkillChoices({ ...choices, additionalSkills });
                          }}
                        />
                      </Field>
                      <Button
                        type="button"
                        variant="remove"
                        className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                        aria-label={`Remove ${skill.name}, entry ${index + 1}`}
                        onClick={() =>
                          commitRequiredSkillChoices({
                            ...choices,
                            additionalSkills: choices.additionalSkills.filter((_, i) => i !== index),
                          })
                        }
                      >
                        <X size={16} aria-hidden="true" />
                      </Button>
                    </ListRow>
                  );
                })}
              </div>
            )}
          </fieldset>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[13px] tabular-nums text-muted-foreground">
            {choices.preferences.length} {choices.preferences.length === 1 ? "preference" : "preferences"} selected
          </p>
          {/* A field that loses the focus can add notes above this button. The press keeps the focus, so the button does not move away before the click. Enter in a field also sends a click, with detail 0, and must not move the focus. */}
          <Button
            type="submit"
            disabled={disabledReason !== undefined}
            aria-describedby={disabledReason}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.focus();
            }}
          >
            Preview skills
          </Button>
        </div>
      </form>

      <section
        aria-labelledby="preview-heading"
        className="mt-6 space-y-4 rounded-lg bg-card px-4 py-5 text-card-foreground shadow-card sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="preview-heading" className="font-display text-2xl font-semibold">
              Skill preview
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Review your skill choices and ranked suggestions. Full build validation comes later.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left"
            onClick={() => {
              document.getElementById("build-choices")?.scrollIntoView({ behavior: "smooth", block: "start" });
              document.getElementById("mainSkill")?.focus({ preventScroll: true });
            }}
          >
            Edit choices
          </Button>
        </div>
        <div id="preview-status" role="status" className="text-[13px] text-muted-foreground">
          {status}
        </div>
        {submission.status === "invalid" && (
          <Alert variant="destructive">
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-5">
                {submission.errors.map((error) => (
                  <li key={`${error.path}-${error.code}`}>{error.message}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {submission.status === "ready" && (
          <Preview
            result={submission.result}
            requestedMainSkill={choices.mainSkill}
            mainSkillMessage={issueFor("target.mainSkill.requestedName")}
            variantNames={variantNames}
            skillLabels={skillLabels}
          />
        )}
      </section>
      <footer className="mt-6 text-[13px] text-muted-foreground">{GGG_NOTICE}</footer>
    </main>
  );
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
