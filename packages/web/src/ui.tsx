// Adapted from the shadcn/ui New York v4 registry. See SHADCN-LICENSE.md.
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { ChevronDownIcon } from "lucide-react";
import { Slot } from "@radix-ui/react-slot";
import type { ComponentProps } from "react";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ring enabled:cursor-pointer disabled:pointer-events-none disabled:opacity-60",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-button enabled:hover:bg-primary-hover",
        secondary: "bg-accent text-warning enabled:hover:bg-secondary-hover enabled:hover:text-accent-foreground",
        outline:
          "bg-secondary text-secondary-foreground ring-1 ring-inset ring-secondary-foreground/20 enabled:hover:bg-secondary-hover",
        ghost: "bg-transparent text-muted-foreground enabled:hover:bg-accent enabled:hover:text-accent-foreground",
        remove: "bg-transparent text-muted-foreground enabled:hover:bg-muted enabled:hover:text-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Button({
  className,
  variant = "default",
  asChild = false,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, className }))}
      {...props}
    />
  );
}

export function Input({ className, type, ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "min-h-10 w-full min-w-0 rounded-md border border-input bg-field px-3 py-2 text-base md:text-sm shadow-well transition-[color,box-shadow] selection:bg-accent selection:text-accent-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-40",
        "focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ring",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className,
      )}
      {...props}
    />
  );
}

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <div
      className="group/native-select relative w-full has-[select:disabled]:opacity-50"
      data-slot="native-select-wrapper"
    >
      <select
        data-slot="native-select"
        className={cn(
          "min-h-10 w-full min-w-0 appearance-none rounded-md border border-input bg-field px-3 py-2 pr-9 text-base md:text-sm shadow-well transition-[color,box-shadow] selection:bg-accent selection:text-accent-foreground disabled:pointer-events-none disabled:cursor-not-allowed",
          "focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ring",
          "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
          className,
        )}
        {...props}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  );
}

const alertVariants = cva(
  "relative grid w-full grid-cols-[0_1fr] items-start gap-y-0.5 rounded-md px-4 py-3 text-sm has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] has-[>svg]:gap-x-3 [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
  {
    variants: {
      variant: { default: "bg-accent text-accent-foreground", destructive: "bg-destructive-surface text-destructive" },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Alert({ className, variant, ...props }: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

export function AlertTitle({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      data-slot="alert-title"
      className={cn("col-start-2 min-h-4 font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

export function AlertDescription({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn("col-start-2 grid min-w-0 justify-items-start gap-1 text-sm [&_p]:leading-relaxed", className)}
      {...props}
    />
  );
}

export function Badge({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "accent" | "warning" }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-[22px] items-center gap-1 rounded-sm px-2 text-[13px] font-semibold",
        tone === "accent"
          ? "bg-accent text-accent-foreground"
          : tone === "warning"
            ? "bg-warning-surface text-warning"
            : "bg-muted text-foreground-soft",
        className,
      )}
      {...props}
    />
  );
}

export function Chip({ className, selected, ...props }: ComponentProps<"button"> & { selected: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-sm border px-3 text-[13px] transition-colors",
        selected
          ? "border-accent-border bg-accent font-semibold text-accent-foreground"
          : "border-transparent bg-muted text-foreground-soft hover:bg-muted-hover",
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-lg bg-card p-6 shadow-card", className)} {...props} />;
}

export function ListRow({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "grid min-h-12 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-3 hover:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

export function Disclosure({ className, ...props }: ComponentProps<"details">) {
  return <details className={cn("group rounded-md bg-muted px-4", className)} {...props} />;
}

export function Notice({ className, tone = "info", ...props }: ComponentProps<"div"> & { tone?: "info" | "danger" }) {
  return (
    <div
      className={cn(
        "flex gap-3 rounded-md px-4 py-3",
        tone === "danger" ? "bg-destructive-surface text-destructive" : "bg-accent text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}
