import { useCallback, useEffect, useRef, useState } from "react";
import { PICKER_QUESTION_OPTIONS, type QuestionsChoice } from "@/lib/quiz";

const ROW = 40;
const WHEEL_STEP_PX = 40;

function labelFor(choice: QuestionsChoice) {
  return choice === "all" ? "All" : String(choice);
}

function optionKey(choice: QuestionsChoice) {
  return choice === "all" ? "all" : String(choice);
}

function indexOfChoice(choice: QuestionsChoice) {
  const i = PICKER_QUESTION_OPTIONS.indexOf(choice);
  return i >= 0 ? i : PICKER_QUESTION_OPTIONS.indexOf(10);
}

type Props = {
  value: QuestionsChoice;
  onChange: (value: QuestionsChoice) => void;
  onEngageChange?: (engaged: boolean) => void;
};

export function QuestionsPerQuizPicker({ value, onChange, onEngageChange }: Props) {
  const index = indexOfChoice(value);
  const [offset, setOffset] = useState(-index * ROW);
  const offsetRef = useRef(offset);
  const drag = useRef<{ y: number; off: number } | null>(null);
  offsetRef.current = offset;
  const listRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const wheelAcc = useRef(0);
  valueRef.current = value;
  onChangeRef.current = onChange;

  useEffect(() => {
    setOffset(-indexOfChoice(value) * ROW);
  }, [value]);

  const selectChoice = useCallback((choice: QuestionsChoice) => {
    const i = indexOfChoice(choice);
    setOffset(-i * ROW);
    wheelAcc.current = 0;
    if (choice !== valueRef.current) onChangeRef.current(choice);
  }, []);

  const stepBy = useCallback((delta: number) => {
    const i = indexOfChoice(valueRef.current);
    const next = PICKER_QUESTION_OPTIONS[Math.min(PICKER_QUESTION_OPTIONS.length - 1, Math.max(0, i + delta))];
    if (next !== undefined) selectChoice(next);
  }, [selectChoice]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      let dy = event.deltaY;
      if (event.deltaMode === 1) dy *= 16;
      else if (event.deltaMode === 2) dy *= 120;
      wheelAcc.current += dy;
      while (wheelAcc.current >= WHEEL_STEP_PX) {
        wheelAcc.current -= WHEEL_STEP_PX;
        stepBy(1);
      }
      while (wheelAcc.current <= -WHEEL_STEP_PX) {
        wheelAcc.current += WHEEL_STEP_PX;
        stepBy(-1);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [stepBy]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      stepBy(1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      stepBy(-1);
    }
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("[data-picker-option]")) return;
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, off: offset };
    onEngageChange?.(true);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return;
    event.stopPropagation();
    const dy = event.clientY - drag.current.y;
    const min = -(PICKER_QUESTION_OPTIONS.length - 1) * ROW;
    const next = Math.min(0, Math.max(min, drag.current.off + dy));
    offsetRef.current = next;
    setOffset(next);
  };

  const snapOffset = (px: number) => {
    const raw = Math.round(-px / ROW);
    const i = Math.min(Math.max(0, raw), PICKER_QUESTION_OPTIONS.length - 1);
    const choice = PICKER_QUESTION_OPTIONS[i];
    if (choice !== undefined) selectChoice(choice);
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if (!drag.current) return;
    event.stopPropagation();
    drag.current = null;
    snapOffset(offsetRef.current);
    onEngageChange?.(false);
  };

  const current = PICKER_QUESTION_OPTIONS[index] ?? value;

  return (
    <div className="flex flex-col items-center gap-1">
      <span id="questions-per-quiz-label" className="text-xs font-medium tracking-wide text-muted uppercase">
        Questions per quiz
      </span>
      <div
        ref={listRef}
        role="listbox"
        aria-labelledby="questions-per-quiz-label"
        aria-valuenow={typeof current === "number" ? current : undefined}
        aria-valuetext={labelFor(current)}
        aria-activedescendant={`qpq-opt-${optionKey(current)}`}
        tabIndex={0}
        className="relative h-[120px] w-24 touch-none overflow-hidden rounded-xl bg-surface outline-none"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerEnter={() => onEngageChange?.(true)}
        onPointerLeave={() => {
          if (!drag.current) onEngageChange?.(false);
        }}
        onFocus={() => onEngageChange?.(true)}
        onBlur={() => onEngageChange?.(false)}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-10 -translate-y-1/2 rounded-lg border border-brass/40 bg-brass/10"
          aria-hidden="true"
        />
        <div
          className="motion-fade flex flex-col items-center transition-transform duration-150 ease-out will-change-transform"
          style={{ transform: `translateY(calc(50% - ${ROW / 2}px + ${offset}px))` }}
        >
          {PICKER_QUESTION_OPTIONS.map((opt) => {
            const i = indexOfChoice(opt);
            const dist = Math.abs(i - index);
            const opacity = dist === 0 ? 1 : dist === 1 ? 0.45 : 0.2;
            const scale = dist === 0 ? 1 : 0.92;
            return (
              <button
                key={optionKey(opt)}
                id={`qpq-opt-${optionKey(opt)}`}
                type="button"
                data-picker-option={optionKey(opt)}
                role="option"
                aria-selected={opt === value}
                className="flex h-10 w-full shrink-0 items-center justify-center font-display text-lg text-fg"
                style={{ opacity, transform: `scale(${scale})` }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  selectChoice(opt);
                }}
              >
                {labelFor(opt)}
              </button>
            );
          })}
        </div>
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {labelFor(current)}
        </span>
      </div>
    </div>
  );
}