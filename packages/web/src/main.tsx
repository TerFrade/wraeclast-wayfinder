import { StrictMode, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Check, Plus, X } from "lucide-react";
import { WEIGHT_LEVELS, type IntentError } from "../../data/src/intent/schema.js";
import { readPreviewData, previewSkills, type PreviewData } from "../../data/src/preview/browser.js";
import { OFF_HAND_ITEM_IDS } from "../../data/src/rank/weapon-pairs.js";
import { requirementOf } from "../../data/src/rank/weapons.js";
import { DEVELOPER_PREFIX } from "../../data/src/blueprint/rules.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { mainSkillIssue, offHandUnavailable } from "./feedback.js";
import { Picker } from "./picker.js";
import { duplicatePreferences, mechanicKey, sameMechanic, skillSuggestions } from "./suggestions.js";
import { mapIntent } from "../../data/src/intent/map.js";
import { isBasicWeaponAttack } from "../../data/src/preview/skill-visibility.js";
import { blockingMessages, Preview, type PreviewResult } from "./preview.js";
import { Alert, AlertDescription, Button, Input, NativeSelect } from "./ui.js";
import "./styles.css";

type DataState = { status: "loading" | "unavailable" } | { status: "ready"; data: PreviewData };
type Submission =
  | { status: "initial" | "edited" }
  | { status: "invalid"; errors: IntentError[] }
  | { status: "ready"; result: PreviewResult };

const fieldsetClass = "min-w-0 space-y-3 px-0 pb-4 pt-1";
const legendClass = "font-display text-lg font-semibold";

function Field({ label, id, message, children, compact }: { label: string; id: string; message?: string; children: ReactNode; compact?: boolean }) {
  return (
    <div className="space-y-1.5">
      <label className={compact ? "sr-only" : "block text-sm font-medium"} htmlFor={id}>{label}</label>
      {children}
      {message && <p id={`${id}-message`} role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{message}</p>}
    </div>
  );
}

function App() {
  const [snapshot, setSnapshot] = useState<DataState>({ status: "loading" });
  const [choices, setChoices] = useState(initialChoices);
  const [submission, setSubmission] = useState<Submission>({ status: "initial" });
  const [mechanicDraft, setMechanicDraft] = useState("");
  const [draftError, setDraftError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function loadData() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}build/preview-data.json`, { signal: controller.signal });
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
    setSubmission((previous) => previous.status === "initial" ? previous : { status: "edited" });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (snapshot.status !== "ready") return;
    if (mechanicDraft.trim()) {
      setDraftError("Add this mechanic or clear the field before previewing.");
      document.getElementById("mechanic-draft")?.focus();
      return;
    }
    const duplicate = duplicatePreferences(choices.preferences.map((preference) => preference.mechanic), snapshot.data).keys().next().value;
    if (duplicate !== undefined) {
      document.getElementById(`preference-${duplicate}-weight`)?.focus();
      return;
    }
    const result = previewSkills(toBuildIntent(choices), snapshot.data);
    setSubmission(result.ok ? { status: "ready", result } : { status: "invalid", errors: result.errors });
  }

  function issueFor(path: string): string | undefined {
    if (submission.status === "invalid") return submission.errors.find((error) => error.path === path)?.message;
    if (submission.status !== "ready") return undefined;
    const { mapped } = submission.result;
    if (path === "target.mainSkill.requestedName") {
      return mainSkillIssue(submission.result, snapshot.status === "ready" ? snapshot.data.rules.weaponRequirements : undefined);
    }
    const entry = mapped.report.find((item) => item.blocking && item.path === path);
    if (entry !== undefined) return entry.reason ?? entry.note ?? "Review this choice.";
    if (path === "weapon.requestedName" && mapped.hard.equipmentPair?.state === "conflict") return mapped.hard.equipmentPair.message ?? "These items cannot be used together.";
  }

  function nameField(key: "mainSkill" | "weapon" | "offHand", label: string, path: string, suggestions: string[], unavailable = false) {
    const message = issueFor(path);
    const descriptions = [message && `${key}-message`, unavailable && "off-hand-help"].filter(Boolean).join(" ");
    return (
      <Field label={label} id={key} message={message}>
        <Picker id={key} value={choices[key]} onChange={(value) => change(key, value)} options={suggestions}
          disabled={unavailable} placeholder={unavailable && !choices[key] ? "Unavailable with this weapon" : undefined} invalid={message !== undefined} describedBy={descriptions || undefined} />
        {unavailable && <p id="off-hand-help" className="text-sm text-muted-foreground">This main-hand weapon leaves no off-hand slot for the available items.</p>}
        {unavailable && choices.offHand !== "" && <Button type="button" variant="outline" onClick={() => change("offHand", "")}>Clear off-hand choice</Button>}
      </Field>
    );
  }

  let status = "Choose your inputs, then preview skills.";
  if (snapshot.status === "loading") status = "Loading the game data snapshot.";
  else if (snapshot.status === "unavailable") status = "Game data unavailable. Prepare the local snapshot and reload this page.";
  else if (submission.status === "edited") status = "Choices changed. Update preview.";
  else if (submission.status === "invalid") status = "Some choices need attention. Check the highlighted fields.";
  else if (submission.status === "ready") {
    const { ranking } = submission.result;
    status = blockingMessages(submission.result).length > 0 ? "Preview blocked. Review the conflicts."
      : ranking.counts.ranked === 0 ? "No candidates found."
      : "Your skill suggestions are ready.";
  }

  const data = snapshot.status === "ready" ? snapshot.data : undefined;
  const noOffHand = offHandUnavailable(choices.weapon, data?.objects.weaponTypes ?? []);
  const skillNames = data?.objects.skills.filter((skill) => !data.unavailableSkillIds.has(skill.id) && !data.hiddenSkillVariants.has(skill.id) && !isBasicWeaponAttack(skill)).map(({ displayName }) => displayName).filter((name) => !name.startsWith(DEVELOPER_PREFIX)) ?? [];
  const suggested = useMemo(() => data === undefined ? [] : skillSuggestions(choices.mainSkill, data), [choices.mainSkill, data]);
  const mainSkill = useMemo(() => data === undefined ? null : mapIntent(toBuildIntent({ ...initialChoices, mainSkill: choices.mainSkill }), data.objects, undefined, data.modifiers, { mainSkillIds: new Set(data.objects.skills.filter((skill) => !data.hiddenSkillVariants.has(skill.id)).map((skill) => skill.id)) }).hard.mainSkill, [choices.mainSkill, data]);
  const weaponRequirement = mainSkill?.resolvedId == null ? undefined : data?.rules.weaponRequirements.get(mainSkill.resolvedId);
  const requirement = weaponRequirement === undefined ? undefined : requirementOf(weaponRequirement);
  const preferredWeapons = requirement?.kind === "weapons" ? requirement.ids : [];
  const weaponNames = (data?.objects.weaponTypes ?? []).filter(({ inGame }) => inGame.state !== "not-in-game").sort((a, b) => Number(preferredWeapons.includes(b.id)) - Number(preferredWeapons.includes(a.id))).map(({ id, name }) => name ?? id);
  const mechanicNames = useMemo(() => [...new Set(data?.objects.tags.filter((tag) => tag.class === "mechanic" && tag.display !== null).map((tag) => tag.display!) ?? [])].sort(), [data]);
  const variantNames = useMemo(() => new Set((data?.objects.skills ?? []).filter((skill) => data?.hiddenSkillVariants.has(skill.id) && data.rules.itemSources.get(skill.id)?.uniqueModifier).map((skill) => skill.displayName)), [data]);
  const duplicates = useMemo(() => data === undefined ? new Map<number, number>() : duplicatePreferences(choices.preferences.map((preference) => preference.mechanic), data), [choices.preferences, data]);
  const selectedKeys = useMemo(() => data === undefined ? [] : choices.preferences.map((preference) => mechanicKey(preference.mechanic, data)), [choices.preferences, data]);
  const mechanicOptions = useMemo(() => data === undefined ? [] : mechanicNames.map((name) => ({ name, key: mechanicKey(name, data) })), [data, mechanicNames]);
  function addPreference(name: string) {
    const trimmed = name.trim();
    if (!trimmed) { setDraftError("Choose a mechanic first."); return; }
    if (data === undefined) return;
    const draftKey = mechanicKey(trimmed, data);
    if (selectedKeys.some((keys) => sameMechanic(keys, draftKey))) {
      setDraftError("Already selected. Change its weight in the list below.");
      return;
    }
    change("preferences", [...choices.preferences, { mechanic: trimmed, weight: "medium" }]);
    setMechanicDraft("");
    setDraftError("");
  }
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5 sm:mb-8">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Wraeclast Wayfinder</p>
          <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Build planner</h1>
        </div>
        {data !== undefined && (
          <details className="max-w-full text-sm text-muted-foreground [overflow-wrap:anywhere]">
            <summary className="cursor-pointer rounded-sm">
              Patch {data.objects.patch}{data.objects.hasUnverifiedPatch && <span className="ml-2 font-semibold text-warning">UNVERIFIED PATCH</span>}
            </summary>
            <p className="mt-2">Snapshot {data.snapshotId}</p>
          </details>
        )}
      </header>

      <form id="build-choices" aria-label="Build choices" onSubmit={submit} className="rounded-xl border border-border bg-card px-4 py-5 sm:p-6">
        <div className="grid min-w-0 gap-x-6 gap-y-2 lg:grid-cols-12">
          <fieldset className={`${fieldsetClass} lg:col-span-3`}>
            <legend className={legendClass}>Play mode</legend>
            <Field label="Play mode" id="acquisition">
              <Picker id="acquisition" value={choices.acquisitionMode === "ssf" ? "Solo Self-Found" : "Trade"} options={["Solo Self-Found", "Trade"]} selectOnly describedBy="acquisition-help"
                onChange={(value) => change("acquisitionMode", value === "Trade" ? "trade" : "ssf")} />
            </Field>
            <p id="acquisition-help" className="text-sm text-muted-foreground">Recorded for later. This choice does not affect skill ranking.</p>
          </fieldset>

          <fieldset className={`${fieldsetClass} lg:col-span-4`}>
            <legend className={legendClass}>Required choices</legend>
            <p className="text-sm text-muted-foreground">Leave any choice blank to keep it open.</p>
            {nameField("mainSkill", "Main Skill", "target.mainSkill.requestedName", [...new Set(skillNames)])}
            {nameField("weapon", "Main-hand weapon", "weapon.requestedName", [...new Set(weaponNames)])}
            {weaponRequirement !== undefined && <p className="text-sm text-muted-foreground">{choices.mainSkill} requires {weaponRequirement}.</p>}
            {nameField("offHand", "Off-hand item", "offHand.requestedName", [...new Set([...weaponNames, ...OFF_HAND_ITEM_IDS])], noOffHand)}
          </fieldset>

          <fieldset className={`${fieldsetClass} lg:col-span-5`}>
            <legend className={legendClass}>Preferences</legend>
            <p className="text-sm text-muted-foreground">Favor a mechanic, such as Attack speed or Area damage.</p>
            {suggested.length > 0 && <div><p className="mb-2 text-sm">Suggested from {choices.mainSkill}</p><div className="flex flex-wrap gap-2">
              {suggested.map((name) => {
                const index = data === undefined ? -1 : selectedKeys.findIndex((keys) => sameMechanic(keys, mechanicKey(name, data)));
                const selected = index >= 0;
                return <Button key={name} type="button" variant="outline" aria-pressed={selected}
                  className={selected ? "border-[#a38c5d] bg-secondary text-secondary-foreground" : "border-border bg-transparent text-muted-foreground"}
                  onClick={() => selected ? change("preferences", choices.preferences.filter((_, current) => current !== index)) : addPreference(name)}>
                  {selected ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}{name}</Button>;
              })}
            </div></div>}
            <Field label="Add a mechanic" id="mechanic-draft" message={draftError || undefined}>
              <Picker id="mechanic-draft" value={mechanicDraft} disabled={data === undefined} options={mechanicOptions.filter(({ key }) => !selectedKeys.some((selected) => sameMechanic(selected, key))).map(({ name }) => name)}
                placeholder="Search mechanics" invalid={Boolean(draftError)} describedBy={draftError ? "mechanic-draft-message" : "mechanic-help"} onSelect={addPreference} onEnter={() => addPreference(mechanicDraft)} onChange={(value) => { setMechanicDraft(value); setDraftError(""); }} />
              <p id="mechanic-help" className="text-sm text-muted-foreground">Select a suggestion or press Enter to add your own.</p>
            </Field>
            {choices.preferences.length > 0 && <><div className="grid grid-cols-[minmax(0,1fr)_7rem_2.5rem] gap-2 text-sm font-medium" aria-hidden="true"><span>Mechanic</span><span>Weight</span></div><div className="max-h-64 space-y-2 overflow-y-auto pr-1" aria-label="Selected preferences">
            {choices.preferences.map((preference, index) => {
              const id = `preference-${index}`;
              const duplicate = duplicates.get(index);
              const message = duplicate === undefined ? issueFor(`preferences[${index}].mechanic`) : `Already selected above. Change its weight instead or remove this entry.`;
              const update = (next: typeof preference) => change("preferences", choices.preferences.map((previous, current) => current === index ? next : previous));
              return (
                <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-start gap-2">
                  <div id={id} className="min-w-0 self-center text-sm [overflow-wrap:anywhere]">{preference.mechanic}{message && <p className="text-destructive">{message}</p>}</div>
                  <Field compact label={`Weight for ${preference.mechanic}`} id={`${id}-weight`}>
                    <NativeSelect id={`${id}-weight`} value={preference.weight} onChange={(event) => {
                      const weight = WEIGHT_LEVELS.find((level) => level === event.currentTarget.value);
                      if (weight !== undefined) update({ ...preference, weight });
                    }}>
                      {WEIGHT_LEVELS.map((level) => <option key={level} value={level}>{level[0]?.toUpperCase()}{level.slice(1)}</option>)}
                    </NativeSelect>
                  </Field>
                  <Button type="button" variant="outline" className="w-10 px-0" aria-label={`Remove ${preference.mechanic}`} onClick={() => change("preferences", choices.preferences.filter((_, current) => current !== index))}>
                    <X size={16} aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
            </div></>}
          </fieldset>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-sm text-muted-foreground">{choices.preferences.length} {choices.preferences.length === 1 ? "preference" : "preferences"} selected</p>
          <Button type="submit" disabled={snapshot.status !== "ready"}>Preview skills</Button>
        </div>
      </form>

      <section aria-labelledby="preview-heading" className="mt-6 space-y-4 rounded-xl border border-border bg-card px-4 py-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 id="preview-heading" className="font-display text-2xl font-semibold">Skill preview</h2>
          <p className="mt-1 text-sm text-muted-foreground">Skill suggestions only; passive choices are not included.</p></div>
          <Button type="button" variant="outline" className="border-border" onClick={() => { document.getElementById("build-choices")?.scrollIntoView({ behavior: "smooth", block: "start" }); document.getElementById("mainSkill")?.focus({ preventScroll: true }); }}>Edit choices</Button>
        </div>
        <div role="status" className="text-sm text-muted-foreground">{status}</div>
        {submission.status === "invalid" && (
          <Alert variant="destructive">
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-5">
                {submission.errors.map((error) => <li key={`${error.path}-${error.code}`}>{error.message}</li>)}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {submission.status === "ready" && <Preview result={submission.result} requestedMainSkill={choices.mainSkill} mainSkillMessage={issueFor("target.mainSkill.requestedName")} variantNames={variantNames} />}
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(<StrictMode><App /></StrictMode>);
}
