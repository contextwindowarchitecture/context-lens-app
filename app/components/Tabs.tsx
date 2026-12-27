import { type KeyboardEvent, useRef } from "react";
import styles from "./controls.module.css";

export interface TabDef {
  id: string;
  label: string;
  /** Muted text at the far right while this tab is selected. */
  hint: string;
}

/** The run view's three tabs. */
export const viewTabs: readonly TabDef[] = [
  { id: "prompt", label: "Prompt", hint: "Pi's request beside the assembled payload" },
  { id: "trace", label: "Trace", hint: "What the assembler decided for each item" },
  { id: "diff", label: "Diff", hint: "This call against its replay" },
];

export const tabId = (base: string, id: string) => `${base}-tab-${id}`;
export const panelId = (base: string, id: string) => `${base}-panel-${id}`;

interface TabsProps {
  /** Prefix for the tab and panel ids. The panel of tab `x` must have the id `panelId(base, x)`. */
  base: string;
  tabs?: readonly TabDef[];
  selected: string;
  onSelect: (id: string) => void;
}

/**
 * A tablist named "View". One tab is in the tab order; Left, Right, Home and End move the focus
 * and the selection together.
 */
export function Tabs({ base, tabs = viewTabs, selected, onSelect }: TabsProps) {
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const at = tabs.findIndex((tab) => tab.id === selected);
    const last = tabs.length - 1;
    const to =
      event.key === "ArrowRight"
        ? at === last
          ? 0
          : at + 1
        : event.key === "ArrowLeft"
          ? at <= 0
            ? last
            : at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : -1;
    const next = tabs[to];
    if (!next) return;
    event.preventDefault();
    onSelect(next.id);
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(base, next.id))}`)?.focus();
  };

  return (
    <div className={styles.tabBar}>
      <div ref={list} className={styles.tabList} role="tablist" aria-label="View">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={tabId(base, tab.id)}
            className={styles.tab}
            aria-selected={tab.id === selected}
            aria-controls={panelId(base, tab.id)}
            tabIndex={tab.id === selected ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={onKeyDown}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <span className={styles.tabHint}>{tabs.find((tab) => tab.id === selected)?.hint}</span>
    </div>
  );
}
