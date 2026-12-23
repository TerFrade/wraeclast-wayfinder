import type { ReactNode } from "react";
import type { FieldFeedback } from "./feedback.js";
import { Field, fieldsetClass, legendClass } from "./form-parts.js";
import { Picker } from "./picker.js";
import { Button } from "./ui.js";
import type { Planner } from "./use-planner.js";

/** A search field for one name, with its message, notice and help text. */
function NameField({
  id,
  label,
  value,
  onChange,
  options,
  firstOptions,
  dividerBefore,
  descriptions,
  skillTexts,
  onSelect,
  onBlur,
  disabled = false,
  placeholder,
  feedback,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  firstOptions?: string[] | undefined;
  dividerBefore?: string;
  descriptions?: ReadonlyMap<string, string>;
  skillTexts?: ReadonlyMap<string, readonly string[]> | undefined;
  onSelect?: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  placeholder: string;
  feedback: FieldFeedback;
  children?: ReactNode;
}) {
  return (
    <Field label={label} id={id} message={feedback.message} notice={feedback.notice}>
      <Picker
        id={id}
        value={value}
        onChange={onChange}
        options={options}
        firstOptions={firstOptions}
        dividerBefore={dividerBefore}
        descriptions={descriptions}
        skillTexts={skillTexts}
        onSelect={onSelect}
        onBlur={onBlur}
        disabled={disabled}
        placeholder={placeholder}
        invalid={feedback.invalid}
        describedBy={feedback.describedBy}
      />
      {children}
    </Field>
  );
}

export function SkillsEquipmentSection({
  skills: { mainSkill, weapon, requirement, offHand },
}: {
  skills: Planner["skills"];
}) {
  return (
    <fieldset className={fieldsetClass}>
      <legend className={legendClass}>Skills & Equipment</legend>
      <NameField
        id="mainSkill"
        label="Main Skill Focus"
        value={mainSkill.value}
        onChange={mainSkill.type}
        options={mainSkill.options}
        firstOptions={mainSkill.firstOptions}
        dividerBefore={mainSkill.dividerBefore}
        descriptions={mainSkill.descriptions}
        skillTexts={mainSkill.skillTexts}
        onSelect={mainSkill.select}
        onBlur={mainSkill.leave}
        placeholder="Search skills"
        feedback={mainSkill.feedback}
      >
        {mainSkill.feedback.showHelp && (
          <p id="main-skill-source" className="text-[13px] text-muted-foreground">
            {mainSkill.source}
          </p>
        )}
      </NameField>
      <NameField
        id="weapon"
        label="Main-hand weapon"
        value={weapon.value}
        onChange={weapon.change}
        options={weapon.options}
        dividerBefore={weapon.dividerBefore}
        placeholder="Search main-hand weapons"
        feedback={weapon.feedback}
      />
      {requirement && (
        <p className="text-[13px] text-muted-foreground">
          {requirement.skill} requires {requirement.weapon}.
        </p>
      )}
      <NameField
        id="offHand"
        label="Off-hand item"
        value={offHand.value}
        onChange={offHand.change}
        options={offHand.options}
        disabled={offHand.unavailable}
        placeholder={offHand.unavailable && !offHand.value ? "Unavailable" : "Search off-hand items"}
        feedback={offHand.feedback}
      >
        {offHand.feedback.showHelp && (
          <p id="off-hand-help" className="text-[13px] text-muted-foreground">
            This main-hand weapon leaves no off-hand slot for the available items.
          </p>
        )}
        {offHand.unavailable && offHand.value !== "" && (
          <Button type="button" variant="outline" onClick={() => offHand.change("")}>
            Clear off-hand choice
          </Button>
        )}
      </NameField>
      <p className="text-[13px] text-muted-foreground">Leave any choice blank to keep it open.</p>
    </fieldset>
  );
}
