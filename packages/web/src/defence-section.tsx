import { MAIN_DEFENCES, SECOND_DEFENCES } from "../../data/src/intent/schema.js";
import { ENGINE_CHOICE } from "./form.js";
import { Field, fieldsetClass, legendClass } from "./form-parts.js";
import { ChoiceSelect } from "./select-controls.js";
import type { Planner } from "./use-planner.js";

const NO_DEFENCE = "None";
const optionsOf = (names: readonly string[]) => names.map((name) => ({ value: name, label: name }));

/** The defences are optional. The second one cannot be the same as the main one. */
export function DefenceSection({ defences: { main, second, choose } }: { defences: Planner["defences"] }) {
  return (
    <fieldset className={fieldsetClass} aria-describedby="defence-help">
      <legend className={legendClass}>Defence</legend>
      <Field label="Main defence" id="main-defence">
        <ChoiceSelect id="main-defence" value={main ?? ENGINE_CHOICE} options={optionsOf([ENGINE_CHOICE, ...MAIN_DEFENCES])} onChange={(value) => choose("main", value)} />
      </Field>
      <Field label="Second defence (optional)" id="second-defence">
        <ChoiceSelect id="second-defence" value={second ?? NO_DEFENCE} options={optionsOf([NO_DEFENCE, ...SECOND_DEFENCES.filter((name) => name !== main)])} onChange={(value) => choose("second", value)} />
      </Field>
      <p id="defence-help" className="text-[13px] text-muted-foreground">
        The passive tree in step 3 uses these choices. They do not change the skill list.
      </p>
    </fieldset>
  );
}
