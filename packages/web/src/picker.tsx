import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Input } from "./ui.js";

export function Picker({ id, value, options, onChange, onSelect, disabled, describedBy, invalid, selectOnly, onEnter, placeholder }: {
  id: string; value: string; options: string[]; onChange: (value: string) => void;
  disabled?: boolean; describedBy?: string; invalid?: boolean; selectOnly?: boolean; onEnter?: () => void; onSelect?: (value: string) => void; placeholder?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = options.filter((option) => selectOnly || showAll || option.toLowerCase().includes(value.trim().toLowerCase())).slice(0, 30);
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId, open]);
  function select(option: string) { if (onSelect) onSelect(option); else onChange(option); setOpen(false); setActive(-1); }
  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { setOpen(false); setActive(-1); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
    }
    if (event.key === "Enter" && open && matches[active] !== undefined) { event.preventDefault(); select(matches[active]); }
    else if (event.key === "Enter" && onEnter !== undefined) { event.preventDefault(); onEnter(); }
  }
  return (
    <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setActive(-1); } }}>
      <Input id={id} className="pr-10" role="combobox" value={value} placeholder={placeholder} disabled={disabled} readOnly={selectOnly} aria-expanded={open && !disabled} aria-controls={open && !disabled ? listId : undefined}
        aria-autocomplete="list" aria-activedescendant={open && !disabled && matches[active] !== undefined ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy} aria-invalid={invalid || undefined} onFocus={() => setOpen(true)} onKeyDown={keyboard}
        onChange={(event) => { onChange(event.currentTarget.value); setShowAll(false); setActive(-1); setOpen(true); }} />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label="Show choices" className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-muted-foreground" onMouseDown={(event) => event.preventDefault()} onClick={() => { document.getElementById(id)?.focus(); setShowAll(true); setActive(-1); setOpen(true); }}>▾</button>
      {open && !disabled && <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-card p-1 shadow-xl">
        {matches.map((option, index) => <li key={option} id={`${listId}-${index}`} role="option" aria-selected={index === active}
          className={`cursor-pointer rounded px-3 py-2 text-sm ${index === active ? "bg-muted text-foreground" : "text-muted-foreground"}`}
          onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => select(option)}>{option}</li>)}
        {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No matching choices.</li>}
      </ul>}
    </div>
  );
}
