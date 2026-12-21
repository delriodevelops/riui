import type { ComponentProps } from "react";

// shadcn/ui fields use RIUI tokens and preserve the native attributes and refs.
export function InputControl({ type, ...props }: ComponentProps<"input">) {
  return <input type={type} data-slot="input" {...props} />;
}
export function TextControl(props: ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" {...props} />;
}
