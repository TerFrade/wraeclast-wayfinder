import { X } from "lucide-react";
import { TEXT_MATCH_NOTE } from "./additional-skills.js";
import {
  ChoiceHeaders,
  choiceRemoveClass,
  choiceRowClass,
  choiceSelectClass,
  Field,
  fieldsetClass,
  legendClass,
} from "./form-parts.js";
import { Picker } from "./picker.js";
import { ChoiceSelect } from "./select-controls.js";
import { Button, ListRow } from "./ui.js";
import type { Planner } from "./use-planner.js";

export function AdditionalSkillsSection({ additional }: { additional: Planner["additional"] }) {
  return (
    <fieldset className={fieldsetClass}>
      <legend className={legendClass}>Additional skills</legend>
      <Field label="Add a skill" id="additional-skill" message={additional.error || undefined}>
        <Picker
          id="additional-skill"
          value={additional.draft}
          options={additional.options}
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

      {additional.rows.length > 0 && (
        <div>
          <ChoiceHeaders name="Skill" control="Role" />
          {additional.rows.map((skill, index) => {
            return (
              <ListRow key={index} className={choiceRowClass}>
                <div className="flex min-w-0 flex-wrap items-center gap-2 [overflow-wrap:anywhere] max-[399px]:col-span-2">
                  <span className="text-sm font-medium text-foreground">{skill.name}</span>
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
                  {skill.weaponReason && <p className="w-full text-[13px] text-warning">{skill.weaponReason}</p>}
                  <details className="w-full text-[13px] text-muted-foreground">
                    <summary className="cursor-pointer">Skill details</summary>
                    <p>
                      {skill.score === null
                        ? "Preference score unavailable."
                        : `Preference match: ${skill.score} points.`}
                    </p>
                    {skill.matches.length > 0 && <p className="whitespace-pre-line">{skill.matches.join(", ")}</p>}
                    <p>Sources: {skill.sources.length > 0 ? skill.sources.join(", ") : "unknown"}.</p>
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
                    onChange={(value) => additional.setRole(index, value)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="remove"
                  className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                  aria-label={`Remove ${skill.name}, entry ${index + 1}`}
                  onClick={() => additional.remove(index)}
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
