import type { ComponentPropsWithRef } from "react";

type IconButtonProps = Omit<ComponentPropsWithRef<"button">, "aria-label"> & {
  /** Required: what the button does, e.g. "More actions for Summer Swim". Also used as the tooltip. */
  "aria-label": string;
  variant?: "ghost" | "secondary" | "primary" | "danger";
};

/**
 * A round 32px button with only an icon in it (40px hit area on phones).
 * It must have an aria-label, which doubles as the hover tooltip.
 */
export function IconButton({
  "aria-label": label,
  title,
  variant = "ghost",
  type = "button",
  className = "",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={`btn btn-${variant} btn-icon ${className}`}
      {...rest}
    />
  );
}
