import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-green)] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--brand-green)] px-4 py-2.5 text-white shadow-[0_8px_24px_rgba(23,158,111,.2)] hover:-translate-y-0.5 hover:bg-[var(--brand-green-dark)]",
        outline:
          "border border-slate-300 bg-white/70 px-4 py-2.5 text-slate-800 hover:border-slate-400 hover:bg-white",
        ghost: "px-3 py-2 text-slate-600 hover:bg-slate-100 hover:text-slate-950",
        icon: "size-10 border border-slate-300 bg-white/55 p-0 text-slate-700 hover:border-slate-400 hover:bg-white",
      },
      size: {
        default: "",
        sm: "h-9 px-3 text-xs",
        lg: "h-12 px-6",
        icon: "size-10 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return <Component className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}
