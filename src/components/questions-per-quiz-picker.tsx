import { useCallback, useEffect, useRef, useState } from "react";
import { PICKER_QUESTION_OPTIONS, type QuestionsChoice } from "@/lib/quiz";

const WINDOW_HEIGHT = 120;
const ROW = 40;
const WHEEL_THRESHOLD = 48;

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

/** translateY so option `index` sits in the vertical centre of the window. */
function offsetForIndex(index: number) {
  return (WINDOW_HEIGHT - ROW) / 2 - index * ROW;
}

function indexFromOffset(px: number) {
  const raw = (WINDOW_HEIGHT / 2 - ROW / 2 - px) / ROW;
  return Math.min(PICKER_QUESTION_OPTIONS.length - 1, Math.max(0, Math.round(raw)));
}

function wheelDeltaPx(event: WheelEvent) {
  let dy = event.deltaY;
  if (event.deltaMode === 1) dy *= ROW;
  else if (event.deltaMode === 2) dy *= WINDOW_HEIGHT;
  return dy;
}

type Props = {
  value: QuestionsChoice;
  onChange: (value: QuestionsChoice) => void;
  onEngageChange?: (engaged: boolean) => void;
};

export function QuestionsPerQuizPicker({ value, onChange, onEngageChange }: Props) {
  const index = indexOfChoice(value);
  const [offset, setOffset] = useState(() => offsetForIndex(index));
  const [dragging, setDragging] = useState(false);
  const offsetRef = useRef(offset);
  const drag = useRef<{ y: number; off: number; moved: boolean; tapChoice?: QuestionsChoice } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onEngageRef = useRef(onEngageChange);
  const wheelAcc = useRef(0);
  valueRef.current = value;
  onChangeRef.current = onChange;
  onEngageRef.current = onEngageChange;
  offsetRef.current = offset;

  useEffect(() => {
    const next = offsetForIndex(indexOfChoice(value));
    offsetRef.current = next;
    setOffset(next);
  }, [value]);

  const selectIndex = useCallback((i: number) => {
    const clamped = Math.min(PICKER_QUESTION_OPTIONS.length - 1, Math.max(0, i));
    const next = offsetForIndex(clamped);
    offsetRef.current = next;
    setOffset(next);
    wheelAcc.current = 0;
    const choice = PICKER_QUESTION_OPTIONS[clamped];
    if (choice !== undefined && choice !== valueRef.current) onChangeRef.current(choice);
  }, []);

  const selectChoice = useCallback(
    (choice: QuestionsChoice) => {
      selectIndex(indexOfChoice(choice));
    },
    [selectIndex],
  );

  const stepBy = useCallback(
    (delta: number) => {
      selectIndex(indexOfChoice(valueRef.current) + delta);
    },
    [selectIndex],
  );

  const flushWheelStep = useCallback(() => {
    if (Math.abs(wheelAcc.current) < WHEEL_THRESHOLD) return;
    stepBy(wheelAcc.current > 0 ? 1 : -1);
    wheelAcc.current = 0;
  }, [stepBy]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      onEngageRef.current?.(true);
      wheelAcc.current += wheelDeltaPx(event);
      flushWheelStep();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [flushWheelStep]);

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

  const beginPointer = (event: React.PointerEvent, tapChoice?: QuestionsChoice) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    listRef.current?.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, off: offsetRef.current, moved: !tapChoice, tapChoice };
    setDragging(true);
    onEngageChange?.(true);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if ((event.target as HTMLElement).closest("[data-picker-option]")) return;
    beginPointer(event);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return;
    event.stopPropagation();
    const dy = event.clientY - drag.current.y;
    if (!drag.current.moved && Math.abs(dy) > 6) drag.current.moved = true;
    if (!drag.current.moved) return;
    const min = offsetForIndex(PICKER_QUESTION_OPTIONS.length - 1);
    const max = offsetForIndex(0);
    const shifted = dy >= 0 ? drag.current.off + dy : drag.current.off - dy;
    const next = Math.min(max, Math.max(min, shifted));
    offsetRef.current = next;
    setOffset(next);
  };

  const endPointer = (event: React.PointerEvent) => {
    if (!drag.current) return;
    event.stopPropagation();
    const { tapChoice, moved } = drag.current;
    drag.current = null;
    setDragging(false);
    if (tapChoice && !moved) selectChoice(tapChoice);
    else selectIndex(indexFromOffset(offsetRef.current));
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
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerEnter={() => onEngageChange?.(true)}
        onPointerLeave={() => {
          if (!drag.current) onEngageChange?.(false);
        }}
        onFocus={() => onEngageChange?.(true)}
        onBlur={() => onEngageChange?.(false)}
      >
        <div
          data-testid="picker-band"
          className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-10 -translate-y-1/2 rounded-lg border border-brass/40 bg-brass/10"
          aria-hidden="true"
        />
        <div
          className={`flex flex-col items-center will-change-transform ${dragging ? "" : "motion-fade transition-transform duration-150 ease-out"}`}
          style={{ transform: `translateY(${offset}px)` }}
        >
          {PICKER_QUESTION_OPTIONS.map((opt, optIndex) => {
            const dist = Math.abs(optIndex - index);
            const opacity = dist === 0 ? 1 : dist === 1 ? 0.45 : 0.2;
            return (
              <button
                key={optionKey(opt)}
                id={`qpq-opt-${optionKey(opt)}`}
                type="button"
                data-picker-option={optionKey(opt)}
                role="option"
                aria-selected={opt === value}
                className="flex h-10 w-full shrink-0 items-center justify-center font-display text-lg text-fg"
                style={{ opacity }}
                onPointerDown={(event) => beginPointer(event, opt)}
                onClick={(event) => {
                  event.stopPropagation();
                  if (drag.current?.moved) return;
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