// shadcn/ui New York button adapted to RIUI's CSS variants.
import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

const buttonVariants = cva("", {
  variants: {
    variant: { default: "btn", primary: "btn btn--primary", ghost: "btn btn--ghost", custom: "" },
    size: { sm: "btn--sm", lg: "btn--lg", icon: "btn--icon" },
  },
});
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={buttonVariants({ variant: variant ?? (className ? "custom" : "default"), size, className })}
      {...props}
    />
  );
}
