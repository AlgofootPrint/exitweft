// Small shadcn/ui-style primitives (MIT patterns), authored for Exitweft.
import React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { cva } from "class-variance-authority";
import * as TabsPrimitive from "@radix-ui/react-tabs";

export const cn = (...inputs) => twMerge(clsx(inputs));

export const buttonVariants = cva(
  "button inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-[background-color,border-color,color,transform,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-signal text-signal-ink hover:bg-[#d0f77e] shadow-[0_0_0_1px_rgb(194_242_95/0.4),0_8px_24px_-8px_rgb(194_242_95/0.45)]",
        secondary:
          "border border-line-strong bg-raised text-fg hover:border-white/20 hover:bg-[#1a1e23]",
        ghost: "text-muted hover:bg-white/5 hover:text-fg",
        link: "h-auto px-0 text-muted underline-offset-4 hover:text-fg hover:underline",
      },
      size: {
        sm: "h-8 px-3 text-[13px]",
        md: "h-9 px-3.5",
        lg: "h-11 px-5",
        icon: "size-8 p-0",
      },
    },
    compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export const Button = React.forwardRef(function Button(
  { className, variant, size, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
});

export function Card({ className, ...props }) {
  return <div className={cn("card", className)} {...props} />;
}

const badgeTones = {
  neutral: "border-line-strong bg-white/[0.03] text-muted",
  signal: "border-signal/25 bg-signal-soft text-signal",
  amber: "border-amber/25 bg-amber-soft text-amber",
  danger: "border-danger/25 bg-danger-soft text-danger",
};
export function Badge({ tone = "neutral", className, ...props }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }) {
  return (
    <span
      className={cn("text-[13px] font-medium text-muted", className)}
      {...props}
    />
  );
}

export function SectionTitle({ eyebrow, title, children, className, id }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
            {eyebrow}
          </div>
        )}
        <h2 id={id} className="text-base font-semibold text-fg">
          {title}
        </h2>
      </div>
      {children}
    </div>
  );
}

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }) {
  return (
    <TabsPrimitive.List
      className={cn(
        "inline-flex h-10 max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-line bg-sunken p-1",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium text-muted transition-colors duration-150 hover:text-fg data-[state=active]:bg-raised data-[state=active]:text-fg data-[state=active]:shadow-[0_0_0_1px_rgb(255_255_255/0.08)] [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }) {
  return (
    <TabsPrimitive.Content
      forceMount
      className={cn("outline-none data-[state=inactive]:hidden", className)}
      {...props}
    />
  );
}

export function Stat({ label, value, hint, tone, className, valueClassName }) {
  const toneClass =
    tone === "positive"
      ? "text-signal"
      : tone === "negative"
        ? "text-danger"
        : tone === "warning"
          ? "text-amber"
          : "text-fg";
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-[13px] text-muted">{label}</div>
      <div
        className={cn(
          "mt-1.5 font-mono text-xl font-medium tracking-tight tabular",
          toneClass,
          valueClassName,
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-xs leading-relaxed text-faint">{hint}</div>}
    </div>
  );
}
