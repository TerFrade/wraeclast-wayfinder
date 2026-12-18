import { useMemo, useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { ChevronDownIcon } from "lucide-react";
import { Input } from "./ui.js";
import { ChoiceSelect, menuItemClass, menuPopupClass } from "./select-controls.js";
import { pickerValueAfterInputEvent } from "./picker-state.js";

export function Picker({ id, value, options, onChange, onSelect, onBlur, disabled, describedBy, invalid, selectOnly, onEnter, placeholder, dividerBefore, descriptions }: {
  id: string; value: string; options: string[]; onChange: (value: string) => void;
  disabled?: boolean; describedBy?: string; invalid?: boolean; selectOnly?: boolean; onEnter?: () => void; onSelect?: (value: string) => void; placeholder?: string; dividerBefore?: string;
  onBlur?: () => void; descriptions?: ReadonlyMap<string, string>;
}) {
  const [showAll, setShowAll] = useState(false);
  const [highlighted, setHighlighted] = useState<string | undefined>();
  const query = value.trim().toLowerCase();
  const matches = useMemo(() => showAll || !query ? options : options.filter((option) => option.toLowerCase().includes(query)), [options, showAll, query]);
  const boundary = dividerBefore === undefined ? -1 : options.indexOf(dividerBefore);
  const visibleDivider = useMemo(() => {
    if (boundary <= 0) return undefined;
    const visible = new Set(matches);
    return options.slice(0, boundary).some((option) => visible.has(option))
      ? options.slice(boundary).find((option) => visible.has(option)) : undefined;
  }, [boundary, matches, options]);
  if (selectOnly) return <ChoiceSelect id={id} value={value} options={options.map((option) => ({ value: option, label: option }))} onChange={onChange} disabled={disabled} describedBy={describedBy} invalid={invalid} dividerBefore={dividerBefore} />;

  return <Combobox.Root<string> items={options} filteredItems={matches} value={null} inputValue={value} disabled={disabled}
    onInputValueChange={(next, details) => { const result = pickerValueAfterInputEvent(value, next, details.reason); if (result !== value) { setShowAll(false); onChange(result); } }}
    onValueChange={(next) => { if (next !== null) { if (onSelect) onSelect(next); else onChange(next); } }}
    onItemHighlighted={(item) => setHighlighted(item)} onOpenChange={(open, details) => { if (open && details.reason !== "input-change") setShowAll(true); if (!open) { setShowAll(false); setHighlighted(undefined); } }}>
    <div className="picker-control relative">
      <Combobox.Input render={<Input />} id={id} className="pr-10" placeholder={placeholder} aria-describedby={describedBy} aria-invalid={invalid || undefined}
        onBlur={onBlur}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && highlighted === undefined && onEnter) { event.preventDefault(); onEnter(); } }} />
      <Combobox.Trigger aria-label="Show choices" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><ChevronDownIcon className="size-4" /></Combobox.Trigger>
    </div>
    <Combobox.Portal><Combobox.Positioner sideOffset={4} align="start" className="z-50"><Combobox.Popup className={menuPopupClass}>
      <Combobox.Empty><span className="block px-3 py-2 text-sm text-muted-foreground">No matching choices.</span></Combobox.Empty>
      <Combobox.List>{(option: string) => <div key={option}>
        {option === visibleDivider && <Combobox.Separator className="my-1 h-px bg-border" />}
        <Combobox.Item value={option} className={menuItemClass}>{option}{descriptions?.has(option) && <span className="text-muted-foreground"> · {descriptions.get(option)}</span>}</Combobox.Item>
      </div>}</Combobox.List>
    </Combobox.Popup></Combobox.Positioner></Combobox.Portal>
  </Combobox.Root>;
}
