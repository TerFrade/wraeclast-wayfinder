import { Check, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { TEXT_MATCH_NOTE } from "./additional-skills.js";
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
import { SkillName } from "./info-box.js";
import { Picker } from "./picker.js";
import { RowWarning, useNewRowFocus } from "./preview.js";
import { ChoiceSelect } from "./select-controls.js";
import { FIRST_COMBINATIONS, focusAfterPress, keepPlace, SOURCE_NAME, WORKS_WELL_ID } from "./skill-list.js";
import { SUGGESTION_STEP } from "./suggestions.js";
import { Button, ListRow } from "./ui.js";
import type { Planner } from "./use-planner.js";

/** The skills that work well with the main skill. An added skill keeps its place in the list. */
function WorksWell({
  list,
  onPress,
}: {
  list: NonNullable<Planner["additional"]["combinations"]>;
  /** A row button, before the press changes the build. */
  onPress: (button: HTMLButtonElement) => void;
}) {
  const [limit, setLimit] = useState(FIRST_COMBINATIONS);
  const { title, skills } = list;
  const shown = Math.min(limit, skills.length);
  const left = skills.length - shown;
  const { rows, firstNew } = useNewRowFocus(shown, skills.length);
  return (
    <section aria-labelledby={WORKS_WELL_ID} className="space-y-2">
      <h3 id={WORKS_WELL_ID} tabIndex={-1} className="font-sans text-sm font-semibold text-foreground">
        {title}
      </h3>
      <p className="text-[13px] text-muted-foreground">
        Ideas from the game data. They do not show how strong a combination is.
      </p>
      <ul ref={rows} aria-labelledby={WORKS_WELL_ID} className="space-y-2">
        {skills.slice(0, shown).map(({ id, label, source, reason, warnings, added }) => (
          <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted px-4 py-3">
            <div className="min-w-0 flex-1 basis-48 space-y-1">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <SkillName id={id} name={label} />
                <span className="text-[13px] text-muted-foreground">{SOURCE_NAME[source]}</span>
              </p>
              <p className="text-[13px] text-foreground-soft">{reason}</p>
              {warnings.map((warning) => (
                <RowWarning key={warning}>{warning}</RowWarning>
              ))}
            </div>
            <Button
              type="button"
              variant={added ? "secondary" : "outline"}
              className="ml-auto"
              aria-label={added ? `Added: ${label}. Remove it.` : `Add ${label}`}
              onClick={onSingleClick(({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
                onPress(currentTarget);
                if (added) list.remove(id);
                else list.add(label);
              })}
            >
              {added ? <Check className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
              {added ? "Added" : "Add"}
            </Button>
          </li>
        ))}
      </ul>
      {(left > 0 || limit > FIRST_COMBINATIONS) && (
        <p role="status" className="text-[13px] tabular-nums text-muted-foreground">
          Showing {shown} of {skills.length} skills.
        </p>
      )}
      {left > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            firstNew.current = shown;
            setLimit(shown + SUGGESTION_STEP);
          }}
        >
          Show {Math.min(left, SUGGESTION_STEP)} more
        </Button>
      )}
    </section>
  );
}

export function AdditionalSkillsSection({ additional }: { additional: Planner["additional"] }) {
  // The last pressed button of the list. It is here and not in the list, because the list can go away with the press.
  const pressed = useRef<{ button: HTMLButtonElement; top: number } | null>(null);
  const hasList = additional.combinations !== undefined;
  useLayoutEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (last === null) return;
    // A press can add a notice or an error text above the list, and it can change the order of the rows.
    keepPlace(last.button, last.top);
    const lost = focusAfterPress(last.button, hasList);
    if (lost !== undefined) focusNear(lost);
  });
  return (
    <fieldset className={fieldsetClass}>
      <legend className={legendClass}>Additional skills</legend>
      <Field label="Add a skill" id="additional-skill" message={additional.error || undefined}>
        <Picker
          id="additional-skill"
          value={additional.draft}
          options={additional.options}
          dividerBefore={additional.dividerBefore}
          matchDetails={additional.details}
          unavailable={additional.unavailable}
          placeholder="Search skills"
          invalid={Boolean(additional.error)}
          describedBy={additional.error ? "additional-skill-message" : "additional-skill-help"}
          onSelect={additional.add}
          onEnter={() => additional.add(additional.draft)}
          onChange={additional.type}
        />
        {!additional.error && (
          <p id="additional-skill-help" className="text-[13px] text-muted-foreground">
            Pick a skill, or press Enter to add your own. {TEXT_MATCH_NOTE} Scores do not confirm compatibility or build
            viability.
          </p>
        )}
      </Field>
      {additional.unscored.length > 0 && (
        <p role="status" className="text-[13px] text-warning">
          Not included in preference scores: {additional.unscored.join(", ")}.
        </p>
      )}

      {additional.combinations && (
        <WorksWell
          key={additional.combinations.mainSkillId}
          list={additional.combinations}
          onPress={(button) => {
            pressed.current = { button, top: button.getBoundingClientRect().top };
          }}
        />
      )}

      {additional.rows.length > 0 && (
        <div>
          <ChoiceHeaders name="Skill" control="Role" />
          {additional.rows.map((skill, index) => {
            return (
              <ListRow key={index} className={choiceRowClass}>
                <div className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere] max-[399px]:col-span-2">
                  <SkillName id={skill.id} name={skill.name} />
                  {skill.source && (
                    <span className="max-w-full rounded-full bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
                      {skill.source}
                    </span>
                  )}
                  {skill.triggered && (
                    <span className="max-w-full rounded-full bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
                      Triggered
                    </span>
                  )}
                  {skill.requirement && (
                    <p
                      className={`w-full text-[13px] ${skill.requirement.conflict ? (skill.mode === "required" ? "text-destructive" : "text-warning") : "text-muted-foreground"}`}
                      role={skill.requirement.conflict && skill.mode === "required" ? "alert" : undefined}
                    >
                      {skill.requirement.message}
                    </p>
                  )}
                  {skill.weaponReason && (
                    <p className={`w-full text-[13px] ${skill.weaponIsNeutral ? "text-muted-foreground" : "text-warning"}`}>
                      {skill.weaponReason}
                    </p>
                  )}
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
                    onChange={(value) => additional.setRole(index, value)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="remove"
                  className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                  aria-label={`Remove ${skill.name}, entry ${index + 1}`}
                  onClick={onSingleClick(() => {
                    additional.remove(index);
                    if (index === additional.rows.length - 1) focusNear("additional-skill");
                  })}
                >
                  <X size={16} aria-hidden="true" />
                </Button>
              </ListRow>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
