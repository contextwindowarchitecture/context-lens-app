import styles from "./Spinner.module.css";

/** The 8px mark of a check in progress. Decorative: the text beside it says what is running. */
export function Spinner() {
  return <span aria-hidden="true" className={styles.spinner} />;
}

/** The 6px hollow ring of a value that has not been checked. */
export function IdleRing() {
  return <span aria-hidden="true" className={styles.ring} />;
}
