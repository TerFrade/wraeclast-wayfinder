import { Check, Plus, X } from "lucide-react";
import { WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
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
import { NO_EFFECT_MESSAGE } from "./suggestions.js";
import { Button, Chip, ListRow } from "./ui.js";
import type { Planner } from "./use-planner.js";

export function PreferencesSection({ preferences }: { preferences: Planner["preferences"] }) {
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
          placeholder="Search mechanics"
          invalid={Boolean(preferences.error)}
          describedBy={preferences.error ? "mechanic-draft-message" : "mechanic-help"}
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
      <p className="text-[13px] text-muted-foreground">Favour a mechanic, for example Attack speed.</p>
      {preferences.suggestions.length > 0 && (
        <div>
          <p className="mb-2 text-sm">Suggested from your selected skills</p>
          <div className="flex flex-wrap gap-2">
            {preferences.suggestions.map(({ name, index }) => {
              const selected = index >= 0;
              return (
                <Chip
                  key={name}
                  selected={selected}
                  onClick={() => (selected ? preferences.remove(index) : preferences.add(name, "skill"))}
                >
                  {selected ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                  {name}
                </Chip>
              );
            })}
          </div>
        </div>
      )}
      {preferences.rows.length > 0 && (
        <div aria-label="Selected preferences">
          <ChoiceHeaders name="Mechanic" control="Weight" />
          {preferences.rows.map(({ mechanic, weight, message, withoutEffect }, index) => {
            const id = `preference-${index}`;
            return (
              <ListRow key={index} className={choiceRowClass}>
                <div id={id} className="min-w-0 text-sm [overflow-wrap:anywhere] max-[399px]:col-span-2">
                  <span className="font-medium text-foreground">{mechanic}</span>
                  {message ? (
                    <p className="text-destructive">{message}</p>
                  ) : (
                    withoutEffect && <p className="text-warning">{NO_EFFECT_MESSAGE}</p>
                  )}
                </div>
                <Field compact label={`Weight for ${mechanic}`} id={`${id}-weight`}>
                  <ChoiceSelect
                    compact
                    id={`${id}-weight`}
                    className={choiceSelectClass}
                    value={weight}
                    options={WEIGHT_LEVELS.map((level) => ({
                      value: level,
                      label: `${level[0]?.toUpperCase()}${level.slice(1)}`,
                    }))}
                    onChange={(value) => preferences.setWeight(index, value)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="remove"
                  className={`${choiceRemoveClass} enabled:hover:text-destructive`}
                  aria-label={`Remove ${mechanic}`}
                  onClick={() => preferences.remove(index)}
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
