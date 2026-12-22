import { Field, fieldsetClass, legendClass } from "./form-parts.js";
import { Picker } from "./picker.js";
import type { Planner } from "./use-planner.js";

export function CharacterSection({ character }: { character: Planner["character"] }) {
  return (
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
                checked={character.acquisitionMode === value}
                onChange={() => character.chooseMode(value)}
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
          value={character.characterClass}
          options={character.classes}
          onChange={character.chooseClass}
        />
        <p id="character-class-help" className="text-[13px] text-muted-foreground">
          Class availability is unverified for this patch.
        </p>
      </Field>
      <Field label="Ascendancy" id="ascendancy">
        <Picker
          id="ascendancy"
          selectOnly
          value={character.ascendancy}
          options={character.ascendancies.options}
          dividerBefore={character.ascendancies.dividerBefore}
          onChange={character.chooseAscendancy}
        />
      </Field>
      <p id="acquisition-help" className="text-[13px] text-muted-foreground">
        Play mode is saved for the campaign guide.
      </p>
    </fieldset>
  );
}
