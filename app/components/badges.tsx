import type { ReactNode } from "react";
import { authorityRole } from "../lib/runfile/contract";
import styles from "./badges.module.css";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export type BadgeStatus = "included" | "compressed" | "excluded" | "verified" | "mismatch";

const badges: Record<BadgeStatus, { label: string; icon: IconName }> = {
  included: { label: "Included", icon: "check" },
  compressed: { label: "Compressed", icon: "compressed" },
  excluded: { label: "Excluded", icon: "minus" },
  verified: { label: "Verified", icon: "check" },
  mismatch: { label: "Mismatch", icon: "cross" },
};

/** An icon and a text label. The label is always visible. */
export function StatusBadge({ status }: { status: BadgeStatus }) {
  const { label, icon } = badges[status];
  return (
    <span className={cx(styles.badge, styles[status])}>
      <Icon name={icon} size="xs" />
      {label}
    </span>
  );
}

/** Marks an item or a text range that a run-file annotation of kind `injection` names. */
export function InjectionTag() {
  return (
    <span className={cx(styles.badge, styles.injection)}>
      <Icon name="warning" size="xs" />
      Injected text
    </span>
  );
}

/** Shown when `scenario.staged` is true. */
export function StagedChip() {
  return (
    <span className={cx(styles.badge, styles.staged)}>
      <Icon name="info" size="md" className={styles.stagedIcon} />
      Staged with a scripted model
    </span>
  );
}

/**
 * The item's `authority` value exactly as CWA writes it. The title is the role's published name
 * and meaning; a value the contract does not list has no title.
 */
export function AuthorityPill({ authority }: { authority: string }) {
  const role = authorityRole(authority);
  return (
    <span className={styles.authority} title={role ? `${role.name}. ${role.text}` : undefined}>
      {authority}
    </span>
  );
}

/** A bordered mono tag for a CWA identifier or a short name. */
export function MonoTag({ children, title }: { children: ReactNode; title?: string | undefined }) {
  return (
    <span className={styles.tag} title={title}>
      {children}
    </span>
  );
}
