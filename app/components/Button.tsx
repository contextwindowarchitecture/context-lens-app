import type { AnchorHTMLAttributes, ComponentPropsWithRef, ReactNode } from "react";
import styles from "./Button.module.css";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "inverse" | "icon" | "ghost" | "danger";

interface Shared {
  variant?: ButtonVariant;
  /** 36px tall, for the run view's top bar. The default is 44px. */
  compact?: boolean;
  icon?: IconName;
  children?: ReactNode;
}

const classes = (variant: ButtonVariant, compact: boolean | undefined, extra?: string) =>
  cx(styles.button, styles[variant], compact && styles.compact, extra);

type ButtonProps = Shared & Omit<ComponentPropsWithRef<"button">, "type" | "style">;

/** An action. `icon` and `ghost` are icon-only: give them an `aria-label`. */
export function Button({
  variant = "secondary",
  compact,
  icon,
  children,
  className,
  ...rest
}: ButtonProps) {
  return (
    <button type="button" className={classes(variant, compact, className)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

type LinkButtonProps = Shared &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "style"> & { href: string };

/** Navigation drawn as a button. `href` is written by the application, never read from a run file. */
export function LinkButton({
  variant = "secondary",
  compact,
  icon,
  children,
  className,
  ...rest
}: LinkButtonProps) {
  return (
    <a className={classes(variant, compact, className)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </a>
  );
}
