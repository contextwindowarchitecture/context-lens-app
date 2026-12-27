import { Button } from "./Button";
import styles from "./controls.module.css";

export const SPEEDS = [0.5, 1, 2] as const;
export type Speed = (typeof SPEEDS)[number];

interface TransportProps {
  playing: boolean;
  speed: Speed;
  /** False on the first turn. */
  canPrevious: boolean;
  /** False on the last turn. */
  canNext: boolean;
  onPrevious: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onSpeed: (speed: Speed) => void;
}

/** Previous, play or pause, next, and the playback speed. */
export function Transport({
  playing,
  speed,
  canPrevious,
  canNext,
  onPrevious,
  onPlayPause,
  onNext,
  onSpeed,
}: TransportProps) {
  return (
    <div className={styles.transport}>
      <Button
        variant="icon"
        icon="previous"
        aria-label="Previous turn"
        disabled={!canPrevious}
        onClick={onPrevious}
      />
      <Button
        variant="primary"
        icon={playing ? "pause" : "play"}
        aria-label={playing ? "Pause" : "Play"}
        onClick={onPlayPause}
      />
      <Button
        variant="icon"
        icon="next"
        aria-label="Next turn"
        disabled={!canNext}
        onClick={onNext}
      />
      <select
        className={styles.speed}
        aria-label="Playback speed"
        value={speed}
        onChange={(event) => {
          const chosen = SPEEDS.find((option) => option === Number(event.target.value));
          if (chosen !== undefined) onSpeed(chosen);
        }}
      >
        {SPEEDS.map((option) => (
          <option key={option} value={option}>
            {option}×
          </option>
        ))}
      </select>
    </div>
  );
}
