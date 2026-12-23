// Adapted from the shadcn/ui Base UI Select and Combobox components. See SHADCN-LICENSE.md.
import { Select } from "@base-ui/react/select";
import { ChevronDownIcon, CheckIcon } from "lucide-react";

export const menuPopupClass =
  "max-h-[min(15rem,var(--available-height))] w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-popover";
export const menuItemClass =
  "relative cursor-pointer rounded px-3 py-2 text-sm [overflow-wrap:anywhere] data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground";

export function ChoiceSelect({
  id,
  value,
  options,
  onChange,
  disabled,
  describedBy,
  invalid,
  dividerBefore,
  className,
  compact,
}: {
  id: string;
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  dividerBefore?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      disabled={disabled}
      items={options}
    >
      <Select.Trigger
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className={`picker-select flex min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-field px-3 text-left shadow-well aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-40 ${compact ? "min-h-8 w-[8.5rem] py-1 text-base md:text-sm mb-0" : "min-h-10 w-full py-2 text-base md:text-sm"} ${className ?? ""}`}
      >
        <Select.Value />
        <Select.Icon>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={4} align="start" alignItemWithTrigger={false} className="z-50">
          <Select.Popup className={menuPopupClass}>
            <Select.List>
              {options.map((option) => (
                <div key={option.value}>
                  {option.value === dividerBefore && <Select.Separator className="my-1 h-px bg-border" />}
                  <Select.Item
                    value={option.value}
                    disabled={option.disabled}
                    className={`${menuItemClass} flex items-center justify-between gap-2 data-[disabled]:cursor-not-allowed data-[disabled]:text-muted-foreground`}
                  >
                    <Select.ItemText>{option.label}</Select.ItemText>
                    <Select.ItemIndicator>
                      <CheckIcon className="size-4" />
                    </Select.ItemIndicator>
                  </Select.Item>
                </div>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
