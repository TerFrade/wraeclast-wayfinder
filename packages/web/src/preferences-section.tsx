import { Ban, Check, CircleAlert, Plus, TriangleAlert, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
import { TEXT_MATCH_NOTE } from "./additional-skills.js";
import { MUST } from "./form.js";
import {
  ChoiceHeaders,
  choiceRemoveClass,
  choiceRowClass,
  choiceSelectClass,
  Field,
  fieldsetClass,
  focusNear,
  legendClass,
} from "./form-parts.js";
import { onSingleClick } from "./press.js";
import { MechanicChip, MechanicName } from "./info-box.js";
import { Picker } from "./picker.js";
import { ChoiceSelect } from "./select-controls.js";
import { keepPlace } from "./skill-list.js";
import { EFFECT_MEANING, GROUP_TEXTS } from "./suggestions.js";
import { Button, Chip, ListRow, Notice } from "./ui.js";
import type { Planner } from "./use-planner.js";

const LEVELS = [...WEIGHT_LEVELS, MUST].map((level) => ({
  value: level,
  label: `${level[0]?.toUpperCase()}${level.slice(1)}`,
}));

const RULE_SCOPE = "This applies to skills. It does not check supports, passives or equipment yet.";

const actionClass = "h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left";

/** The tags in the name of an effect. The page adds one only when the player presses its button. */
function TagButtons({ names, add }: { names: readonly string[]; add: (name: string) => void }) {
  if (names.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {names.map((name) => (
        <Button
          key={name}
          type="button"
          variant="secondary"
          className={actionClass}
          onClick={onSingleClick(() => {
            add(name);
            focusNear("mechanic-draft");
          })}
        >
          Add {name}
        </Button>
      ))}
    </div>
  );
}

/** Runs an action near the "Never use" field that can remove its own button. */
const actNear = (action: () => void) =>
  onSingleClick(() => {
    action();
    focusNear("never-use-draft");
  });

/** The conflicts with "Never use" and their actions. The form and the list view show it, never both. */
export function NeverUseConflicts({ neverUse }: { neverUse: Planner["neverUse"] }) {
  if (neverUse.conflicts.length === 0) return null;
  return (
    <Notice id="never-use-conflict" role="alert" tone="danger">
      <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold">Conflict with “Never use”</p>
        {neverUse.conflicts.map(({ mechanic, texts, mainSkill, required }) => (
          <div key={mechanic} className="space-y-2 text-sm">
            {texts.map((text) => (
              <p key={text}>{text}</p>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                className={actionClass}
                onClick={actNear(() => neverUse.remove(mechanic))}
              >
                Allow {mechanic}
              </Button>
              {mainSkill && (
                <Button
                  type="button"
                  variant="secondary"
                  className={actionClass}
                  onClick={neverUse.changeMainSkill}
                >
                  Change main skill
                </Button>
              )}
              {required.map(({ skill, index }) => (
                <Button
                  key={index}
                  type="button"
                  variant="secondary"
                  className={actionClass}
                  onClick={actNear(() => neverUse.makeInterested(index))}
                >
                  Change {skill} to Interested
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Notice>
  );
}

function NeverUse({ neverUse, showConflicts }: { neverUse: Planner["neverUse"]; showConflicts: boolean }) {
  const id = "never-use-draft";
  return (
    <div className="space-y-3">
      <Field label="Never use" id={id} message={neverUse.error || undefined}>
        <Picker
          id={id}
          value={neverUse.draft}
          disabled={!neverUse.ready}
          options={neverUse.options}
          groups={neverUse.groups}
          groupTexts={GROUP_TEXTS}
          searchWords={neverUse.searchWords}
          placeholder="Search mechanics"
          invalid={Boolean(neverUse.error)}
          describedBy={neverUse.error ? `${id}-message` : "never-use-help"}
          onSelect={neverUse.add}
          onEnter={() => neverUse.add(neverUse.draft)}
          onChange={neverUse.type}
        />
      </Field>
      {neverUse.canMove && (
        <Button type="button" variant="secondary" className={actionClass} onClick={actNear(neverUse.moveHere)}>
          Move {neverUse.draft.trim()} to “Never use”
        </Button>
      )}
      <p id="never-use-help" className="text-[13px] text-muted-foreground">
        The list does not suggest skills that have this mechanic. {RULE_SCOPE}
      </p>
      {neverUse.names.length > 0 && (
        <ul aria-label="Never use" className="flex flex-wrap gap-2">
          {neverUse.names.map((name) => (
            <li
              key={name}
              className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-sm bg-muted pl-3 text-[13px] text-foreground [overflow-wrap:anywhere]"
            >
              <Ban className="size-4 shrink-0" aria-hidden="true" />
              <MechanicName name={name} />
              <Button
                type="button"
                variant="remove"
                className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                aria-label={`Remove ${name} from “Never use”`}
                onClick={actNear(() => neverUse.remove(name))}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {showConflicts && <NeverUseConflicts neverUse={neverUse} />}
      {neverUse.warnings.length > 0 && (
        <ul role="status" className="space-y-1 text-[13px] text-warning">
          {neverUse.warnings.map((text) => (
            <li key={text} className="flex items-start gap-2">
              <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Warning: {text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The mechanics of the selected skills. A press adds one to the preferences or removes it. */
function MechanicButtons({
  id,
  title,
  items,
  preferences,
}: {
  id: string;
  title: string;
  items: Planner["preferences"]["suggestions"];
  preferences: Planner["preferences"];
}) {
  // A press changes the skill list above these buttons. The buttons must stay below the pointer.
  const group = useRef<HTMLDivElement>(null);
  const pressedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const top = pressedAt.current;
    pressedAt.current = null;
    if (top !== null && group.current !== null) keepPlace(group.current, top);
  });
  if (items.length === 0) return null;
  return (
    <div>
      <p id={id} className="mb-2 text-sm">
        {title}
      </p>
      <div ref={group} role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {items.map(({ name, index, neverUse: never }) => {
          const selected = index >= 0;
          if (never)
            return (
              <Chip key={name} selected={false} disabled className="cursor-not-allowed opacity-60">
                <Ban size={14} aria-hidden="true" />
                {name} · Never use
              </Chip>
            );
          return (
            <MechanicChip
              key={name}
              name={name}
              selected={selected}
              onClick={() => {
                pressedAt.current = group.current?.getBoundingClientRect().top ?? null;
                if (selected) preferences.remove(index);
                else preferences.add(name, "skill");
              }}
              icon={selected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
            />
          );
        })}
      </div>
    </div>
  );
}

export function PreferencesSection({
  preferences,
  neverUse,
  showConflicts = true,
}: {
  preferences: Planner["preferences"];
  neverUse: Planner["neverUse"];
  /** The list view shows the conflicts with "Never use" above the section. */
  showConflicts?: boolean;
}) {
  return (
    <fieldset className={fieldsetClass}>
      <legend className={legendClass}>Preferences</legend>
      <p className="text-[13px] text-muted-foreground">
        Skill scores add the points for matched preferences: High 4, Medium 2, Low 1. A score is a preference match, not
        a measure of build strength.
      </p>
      <Field label="Add a mechanic" id="mechanic-draft" message={preferences.error || undefined}>
        <Picker
          id="mechanic-draft"
          value={preferences.draft}
          disabled={!preferences.ready}
          options={preferences.options}
          searchOptions={preferences.searchOptions}
          descriptions={preferences.descriptions}
          groups={preferences.groups}
          groupTexts={GROUP_TEXTS}
          searchWords={preferences.searchWords}
          placeholder="Search mechanics"
          invalid={Boolean(preferences.error)}
          describedBy={[
            preferences.error ? "mechanic-draft-message" : "mechanic-help",
            ...(preferences.draftProblem ? ["mechanic-problem"] : []),
          ].join(" ")}
          note={preferences.draftProblem}
          onSelect={(value) => preferences.add(value)}
          onEnter={() => preferences.add(preferences.draft)}
          onChange={preferences.type}
        />
        {!preferences.error && (
          <p id="mechanic-help" className="text-[13px] text-muted-foreground">
            Select a suggestion or press Enter to add your own.
          </p>
        )}
      </Field>
      {preferences.draftProblem && (
        <p id="mechanic-problem" className="text-sm text-warning [overflow-wrap:anywhere]">
          {preferences.draftProblem}
        </p>
      )}
      <TagButtons names={preferences.draftTags} add={preferences.add} />
      {preferences.canMove && (
        <Button
          type="button"
          variant="secondary"
          className={actionClass}
          onClick={() => {
            preferences.moveHere();
            focusNear("mechanic-draft");
          }}
        >
          Move {preferences.draft.trim()} to your preferences
        </Button>
      )}
      <p className="text-[13px] text-muted-foreground">
        Favour a mechanic, for example Attack speed. {EFFECT_MEANING} {TEXT_MATCH_NOTE}
      </p>
      <p className="text-[13px] text-muted-foreground">
        Set a mechanic to Must to suggest only skills that have it. A Must gives no points. {RULE_SCOPE}
      </p>
      <MechanicButtons
        id="suggested-mechanics"
        title="Suggested from your selected skills"
        items={preferences.suggestions}
        preferences={preferences}
      />
      <MechanicButtons
        id="caused-mechanics"
        title="Your skills can cause"
        items={preferences.causes}
        preferences={preferences}
      />
      {preferences.rows.length > 0 && (
        <div role="group" aria-label="Selected preferences">
          <ChoiceHeaders name="Mechanic" control="Weight" />
          {preferences.rows.map(({ mechanic, weight, message, problem, notes, tags, canBeMust, notice }, index) => {
            const id = `preference-${index}`;
            return (
              <ListRow key={index} className={choiceRowClass}>
                <div id={id} className="min-w-0 text-sm [overflow-wrap:anywhere] max-[399px]:col-span-2">
                  <MechanicName name={mechanic} />
                  {message ? (
                    <p className="text-destructive">{message}</p>
                  ) : (
                    <>
                      {problem && <p className="text-warning">{problem}</p>}
                      <TagButtons names={tags} add={preferences.add} />
                    </>
                  )}
                  {!message &&
                    notes.map((note) => (
                      <p key={note} className="text-[13px] text-muted-foreground">
                        {note}
                      </p>
                    ))}
                  {notice && (
                    <p role="status" className="flex items-start gap-2 text-[13px] text-warning">
                      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">Notice: {notice}</span>
                    </p>
                  )}
                  {!canBeMust && (
                    <p id={`${id}-no-must`} className="text-[13px] text-muted-foreground">
                      This can’t be a Must, because the engine can’t check it for each skill.
                    </p>
                  )}
                </div>
                <Field compact label={`Weight for ${mechanic}`} id={`${id}-weight`}>
                  <ChoiceSelect
                    compact
                    id={`${id}-weight`}
                    className={choiceSelectClass}
                    value={weight}
                    describedBy={canBeMust ? undefined : `${id}-no-must`}
                    options={LEVELS.map((level) => (level.value === MUST ? { ...level, disabled: !canBeMust } : level))}
                    onChange={(value) => preferences.setWeight(index, value)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="remove"
                  className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                  aria-label={`Remove ${mechanic}`}
                  onClick={onSingleClick(() => {
                    preferences.remove(index);
                    // The next preference takes the place and the button of this one. The last one has no next.
                    if (index === preferences.rows.length - 1) focusNear("mechanic-draft");
                  })}
                >
                  <X size={16} aria-hidden="true" />
                </Button>
              </ListRow>
            );
          })}
        </div>
      )}
      <NeverUse neverUse={neverUse} showConflicts={showConflicts} />
    </fieldset>
  );
}
