import type { ComponentPropsWithoutRef } from "react";

import { cx } from "@/lib/cx";

type Props = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "outline" | "ghost";
  size?: "sm" | "md";
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: Props) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        size === "sm" ? "h-9 px-3 text-sm" : "h-11 px-4 text-sm",
        variant === "primary" &&
          "bg-brand text-brand-foreground hover:bg-brand/90",
        variant === "outline" &&
          "border border-border bg-transparent text-foreground hover:bg-white/5",
        variant === "ghost" && "bg-transparent text-foreground hover:bg-white/5",
        className,
      )}
      {...props}
    />
  );
}


