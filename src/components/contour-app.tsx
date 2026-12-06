import { useCallback, useEffect, useRef, useState } from "react";
import { Compass, Droplets, Flag, Flame, Globe, Home, Minus, Mountain, Plus, RotateCcw, Shuffle, Spline, Waves } from "lucide-react";
import {
  clampScale,
  dragRotate,
  drawScene,
  hitTest,
  lerpAngle,
  loadWorld,
  resetWorldLoad,
  lonLatScreen,
  makeProjection,
  world,
  type Item,
  type Kind,
  type LonLat,
  type Scene,
  type View,
} from "@/lib/globe";
import {
  DEFAULT_QUESTION_COUNT,
  EMPTY,
  QUESTIONS_PER_QUIZ_KEY,
  STORAGE_KEY,
  accuracy,
  loadQuestionsPerQuiz,
  makeItems,
  parseMemory,
  poolFor,
  recordAnswer,
  recordReveal,
  recordRoundDone,
  resolveQuestionCount,
  resultLine,
  type CatId,
  type Memory,
  type QuestionsChoice,
} from "@/lib/quiz";
import { QuestionsPerQuizPicker } from "@/components/questions-per-quiz-picker";
import { leaveRoundUiState, resetGlobeView } from "@/lib/navigation";



type Lock = { item: Item; ok: boolean; picked: Item | null; ll: LonLat | null; reveal?: boolean };

type Round = {
  cat: CatId;
  items: Item[];
  index: number;
  turns: { ok: boolean }[];
};


const HINT: Record<Kind, string> = {
  continent: "Tap the landmass.",
  ocean: "Tap the open water, not an inland sea.",
  sea: "Brass outlines mark seas, bays, and gulfs.",
  country: "Borders only. Dots are the smallest countries — zoom in.",
  river: "Follow the blue lines. Zoom if two run close.",
  lake: "Lakes are the filled water sitting on the land.",
  range: "Ridgelines are ranges. Triangles are peaks.",
  peak: "Triangles mark peaks. Zoom if a cluster sits tight.",
  volcano: "Each mark is a volcano. Zoom if they overlap.",
};

const CATS: { id: CatId; label: string; icon: typeof Globe }[] = [
  { id: "mixed", label: "Mixed", icon: Shuffle },
  { id: "continents", label: "Continents", icon: Globe },
  { id: "oceans", label: "Oceans", icon: Waves },
  { id: "seas", label: "Seas", icon: Compass },
  { id: "countries", label: "Countries", icon: Flag },
  { id: "rivers", label: "Rivers", icon: Spline },
  { id: "lakes", label: "Lakes", icon: Droplets },
  { id: "mountains", label: "Mountains", icon: Mountain },
  { id: "volcanoes", label: "Volcanoes", icon: Flame },
];



function eyebrow(kind: Kind) {
  switch (kind) {
    case "continent":
      return "Continent";
    case "ocean":
      return "Ocean";
    case "sea":
      return "Sea";
    case "country":
      return "Country";
    case "river":
      return "River";
    case "lake":
      return "Lake";
    case "range":
      return "Mountain range";
    case "peak":
      return "Peak";
    case "volcano":
      return "Volcano";
  }
}

export function ContourApp() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View>({ rotate: [-12, -18], scale: 180, base: 180 });
  const paintRef = useRef<() => void>(() => {});
  const spinning = useRef(true);
  const sceneRef = useRef<Scene>({ focus: "home", highlight: null, mark: null });
  const labelAnchor = useRef<LonLat | null>(null);
  const flight = useRef<{ from: [number, number]; to: [number, number]; start: number } | null>(null);
  const dirty = useRef(true);
  const kickRef = useRef<() => void>(() => {});
  const loopRunning = useRef(false);

  const [memory, setMemory] = useState<Memory>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState(false);
  const [mapLoadAttempt, setMapLoadAttempt] = useState(0);
  const [phase, setPhase] = useState<"home" | "play" | "result">("home");
  const [round, setRound] = useState<Round | null>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [review, setReview] = useState<Item | null>(null);
  const [questionsPerQuiz, setQuestionsPerQuiz] = useState<QuestionsChoice>(DEFAULT_QUESTION_COUNT);
  const questionsTouched = useRef(false);
  const hadStoredQuestions = useRef(false);
  const [pickerEngaged, setPickerEngaged] = useState(false);
  const pickerEngagedRef = useRef(false);

  const setPickerEngagedSync = useCallback(
    (engaged: boolean) => {
      pickerEngagedRef.current = engaged;
      setPickerEngaged(engaged);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      spinning.current = phase === "home" && !reduced && !engaged;
      kickRef.current();
    },
    [phase],
  );
  const [prefsHydrated, setPrefsHydrated] = useState(false);

  useEffect(() => {
    let raw: string | null = null;
    let qRaw: string | null = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      qRaw = localStorage.getItem(QUESTIONS_PER_QUIZ_KEY);
    } catch {
      raw = null;
      qRaw = null;
    }
    setMemory(parseMemory(raw));
    hadStoredQuestions.current = qRaw !== null && qRaw.trim() !== "";
    setQuestionsPerQuiz(loadQuestionsPerQuiz(qRaw));
    setHydrated(true);
    setPrefsHydrated(true);
  }, []);

  useEffect(() => {
    if (!prefsHydrated) return;
    if (!questionsTouched.current && !hadStoredQuestions.current) return;
    try {
      localStorage.setItem(QUESTIONS_PER_QUIZ_KEY, JSON.stringify(questionsPerQuiz));
    } catch {
      // ignore storage errors
    }
  }, [questionsPerQuiz, prefsHydrated]);

  useEffect(() => {
    let cancelled = false;
    setMapLoadError(false);
    setMapReady(false);
    loadWorld()
      .then(() => {
        if (!cancelled) {
          setMapReady(true);
          setMapLoadError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMapReady(false);
          setMapLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mapLoadAttempt]);

  function retryMapLoad() {
    resetWorldLoad();
    setMapLoadAttempt((n) => n + 1);
  }

  useEffect(() => {
    if (mapReady) kickRef.current();
  }, [mapReady]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
    } catch {
      // storage unavailable (private mode / quota): keep playing without saving
    }
  }, [memory, hydrated]);

  const paint = useCallback(() => {
    if (!mapReady) return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    if (width < 2 || height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    const bw = Math.round(width * dpr);
    const bh = Math.round(height * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const base = Math.min(width, height) * 0.46;
    const view = viewRef.current;
    if (!view.base) view.base = base;
    if (Math.abs(view.base - base) > 0.5) {
      const zoom = view.scale / view.base;
      view.base = base;
      view.scale = clampScale(base * zoom, base);
    }
    const projection = makeProjection(width, height, view);
    drawScene(ctx, width, height, projection, sceneRef.current);
    canvas.dataset.rotateLon = view.rotate[0].toFixed(4);
    const label = labelRef.current;
    const anchor = labelAnchor.current;
    if (label) {
      const point = anchor ? lonLatScreen(projection, anchor[0], anchor[1]) : null;
      if (!point) label.style.opacity = "0";
      else {
        label.style.opacity = "1";
        label.style.transform = `translate(${point[0]}px, ${point[1]}px) translate(-50%, -130%)`;
      }
    }
  }, [mapReady]);

  paintRef.current = paint;

  useEffect(() => {
    if (!mapReady) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => kickRef.current());
    observer.observe(wrap);
    kickRef.current();
    return () => observer.disconnect();
  }, [mapReady]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(32, now - last);
      last = now;
      const fly = flight.current;
      let moved = false;
      if (fly) {
        const t = Math.min(1, (now - fly.start) / 560);
        const e = t * t * (3 - 2 * t);
        viewRef.current.rotate = [lerpAngle(fly.from[0], fly.to[0], e), fly.from[1] + (fly.to[1] - fly.from[1]) * e];
        if (t >= 1) flight.current = null;
        moved = true;
      } else if (spinning.current && !pickerEngagedRef.current) {
        viewRef.current.rotate = [viewRef.current.rotate[0] + dt * 0.014, viewRef.current.rotate[1]];
        moved = true;
      }
      if (moved || dirty.current) {
        paintRef.current();
        dirty.current = false;
      }
      if (spinning.current || flight.current || dirty.current) frame = requestAnimationFrame(loop);
      else loopRunning.current = false;
    };
    kickRef.current = () => {
      dirty.current = true;
      if (loopRunning.current) return;
      loopRunning.current = true;
      last = performance.now();
      frame = requestAnimationFrame(loop);
    };
    kickRef.current();
    return () => {
      loopRunning.current = false;
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pickerEngagedRef.current = pickerEngaged;
    spinning.current = phase === "home" && !reduced && !pickerEngaged;
    kickRef.current();
  }, [phase, pickerEngaged]);

  const current = round?.items[round.index] ?? null;
  const highlight = phase === "play" ? (lock?.item ?? null) : review;
  const focus: Scene["focus"] = highlight?.kind ?? (phase === "play" && current ? current.kind : "home");
  sceneRef.current = {
    focus,
    highlight,
    mark: lock?.reveal ? { ll: lock.item.anchor, ok: true } : lock?.ll ? { ll: lock.ll, ok: lock.ok } : null,
  };
  labelAnchor.current = highlight?.anchor ?? null;

  useEffect(() => {
    kickRef.current();
  }, [phase, lock, review, round?.index, current?.id]);

  function animateTo(anchor: LonLat) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const to: [number, number] = [-anchor[0], Math.max(-82, Math.min(82, -anchor[1]))];
    spinning.current = false;
    if (reduced) {
      viewRef.current.rotate = to;
      flight.current = null;
      kickRef.current();
      return;
    }
    flight.current = {
      from: [viewRef.current.rotate[0], viewRef.current.rotate[1]],
      to,
      start: performance.now(),
    };
    kickRef.current();
  }

  function start(cat: CatId, items?: Item[]) {
    const count = resolveQuestionCount(questionsPerQuiz, cat);
    const next = items ?? makeItems(cat, memory, world.items, Math.random, count);
    if (!next.length) return;
    setRound({ cat, items: next, index: 0, turns: [] });
    setLock(null);
    setNote(null);
    setReview(null);
    setPhase("play");
    spinning.current = false;
  }

  function goHome() {
    const next = leaveRoundUiState();
    setPhase(next.phase);
    setRound(next.round);
    setLock(next.lock);
    setNote(next.note);
    setReview(next.review);
    flight.current = null;
    resetGlobeView(viewRef.current);
    kickRef.current();
  }

  function answer(x: number, y: number) {
    if (phase !== "play" || !round || lock) return;
    const item = round.items[round.index];
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const projection = makeProjection(rect.width, rect.height, viewRef.current);
    const hit = hitTest(item, projection, x, y);
    if (hit.status === "off") return;
    if (hit.status === "ambiguous") {
      setNote("Too close to tell. Zoom in, then tap again.");
      return;
    }
    const ll = projection.invert([x, y]);
    const ok = hit.status === "correct";
    const picked = hit.status === "wrong" ? hit.picked : null;
    setNote(null);
    setLock({
      item,
      ok,
      picked,
      ll: ll && Number.isFinite(ll[0]) ? [ll[0], ll[1]] : null,
    });
    setMemory((prev) => recordAnswer(prev, item, ok));
    animateTo(item.anchor);
  }

  function revealAnswer() {
    if (phase !== "play" || !round || lock) return;
    const item = round.items[round.index];
    setNote(null);
    setLock({ item, ok: false, picked: null, ll: null, reveal: true });
    setMemory((prev) => recordReveal(prev, item));
    animateTo(item.anchor);
  }

  function next() {
    if (!round || !lock) return;
    const turns = [...round.turns, { ok: lock.ok }];
    if (round.index + 1 >= round.items.length) {
      setRound({ ...round, turns });
      setLock(null);
      setReview(null);
      setPhase("result");
      setMemory((prev) => recordRoundDone(prev));
      return;
    }
    setRound({ ...round, index: round.index + 1, turns });
    setLock(null);
    setNote(null);
  }

  useEffect(() => {
    if (!mapReady) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let mode: "none" | "drag" | "pinch" = "none";
    let last = { x: 0, y: 0 };
    let moved = 0;
    let pinch0 = 0;
    let scale0 = 1;

    const local = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const down = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, local(event));
      if (pointers.size === 1) {
        mode = "drag";
        last = local(event);
        moved = 0;
      } else {
        mode = "pinch";
        const [a, b] = [...pointers.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        scale0 = viewRef.current.scale;
        moved = 30;
      }
    };

    const move = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      const point = local(event);
      pointers.set(event.pointerId, point);
      if (mode === "drag" && pointers.size === 1) {
        const dx = point.x - last.x;
        const dy = point.y - last.y;
        moved += Math.hypot(dx, dy);
        last = point;
        if (moved > 5) {
          spinning.current = false;
          flight.current = null;
          viewRef.current.rotate = dragRotate(viewRef.current.rotate, dx, dy, viewRef.current.scale);
          dirty.current = true;
          paintRef.current();
          dirty.current = false;
          kickRef.current();
        }
      } else if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        viewRef.current.scale = clampScale(scale0 * (dist / pinch0), viewRef.current.base);
        dirty.current = true;
        paintRef.current();
        dirty.current = false;
        kickRef.current();
      }
    };

    const up = (event: PointerEvent) => {
      const tap = mode === "drag" && pointers.size === 1 && moved < 8;
      const point = pointers.get(event.pointerId) ?? local(event);
      pointers.delete(event.pointerId);
      if (pointers.size === 0) mode = "none";
      else {
        mode = "drag";
        last = [...pointers.values()][0];
        moved = 30;
      }
      if (tap) answerRef.current(point.x, point.y);
    };

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      canvas.dataset.globeWheel = String((Number(canvas.dataset.globeWheel) || 0) + 1);
      const factor = event.deltaY < 0 ? 1.09 : 0.92;
      viewRef.current.scale = clampScale(viewRef.current.scale * factor, viewRef.current.base);
      kickRef.current();
    };

    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("wheel", wheel);
    };
  }, [mapReady]);

  const answerRef = useRef(answer);
  answerRef.current = answer;

  const correctCount = round?.turns.filter((turn) => turn.ok).length ?? 0;
  const liveCorrect = correctCount + (lock?.ok ? 1 : 0);
  const catLabel = CATS.find((cat) => cat.id === round?.cat)?.label ?? "Mixed";

  function zoom(factor: number) {
    viewRef.current.scale = clampScale(viewRef.current.scale * factor, viewRef.current.base);
    kickRef.current();
  }

  const card = (() => {
    if (phase === "home") {
      return (
        <div className="px-4">
          <p className="font-display text-3xl leading-tight text-fg">Point to the place.</p>
          <p className="mt-1 max-w-md text-sm leading-relaxed text-muted">
            Nothing on the globe is named. Drag to turn it, pinch or zoom, then tap the contour.
          </p>
        </div>
      );
    }
    if (phase === "result" && round) {
      const total = round.items.length;
      const line = resultLine(correctCount, total);
      return (
        <div className="mx-4 rounded-2xl bg-paper px-4 py-3 text-ink">
          <p className="text-xs font-medium tracking-wide text-ink-soft uppercase">{catLabel}</p>
          <p className="font-display text-3xl leading-none">
            {correctCount}
            <span className="text-ink-soft"> / {total}</span>
          </p>
          <p className="mt-1 text-sm text-ink-soft">{line}</p>
        </div>
      );
    }
    if (!current) return null;
    const detail = lock
      ? lock.reveal
        ? `Here it is — ${lock.item.name}.`
        : lock.ok
          ? "Correct."
          : lock.picked
            ? `That’s ${lock.picked.label}.`
            : "Not there. The right place is marked."
      : (note ?? HINT[current.kind]);
    return (
      <div className="mx-4 rounded-2xl bg-paper px-4 py-3 text-ink">
        <p className="text-xs font-medium tracking-wide text-ink-soft uppercase">{eyebrow(current.kind)}</p>
        <p className="font-display text-2xl leading-tight">{lock?.reveal ? lock.item.name : `Tap ${current.label}`}</p>
        <p className={`mt-1 text-sm ${lock ? (lock.ok ? "text-good" : lock.reveal ? "text-ink" : "text-bad") : "text-ink-soft"}`}>
          {detail}
        </p>
        {!lock && (
          <button type="button" onClick={revealAnswer} className="mt-3 h-11 rounded-full bg-ink px-4 text-sm font-medium text-paper">
            Don't know
          </button>
        )}
      </div>
    );
  })();

  const misses = phase === "result" && round ? round.items.filter((_, index) => round.turns[index] && !round.turns[index].ok) : [];

  if (!mapReady) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center text-fg">
        <p className="font-display text-xl">Contour</p>
        {mapLoadError ? (
          <>
            <p className="max-w-sm text-sm text-bad">Could not load the map data. Check your connection and try again.</p>
            <button type="button" onClick={retryMapLoad} className="h-11 rounded-full bg-brass px-5 text-sm font-medium text-brass-ink">
              Retry
            </button>
          </>
        ) : (
          <p className="text-sm text-muted">Loading map…</p>
        )}
      </main>
    );
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-bg text-fg select-none">
      <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
        {phase === "home" ? (
          <p className="font-display text-xl leading-none text-fg">Contour</p>
        ) : (
          <button
            type="button"
            onClick={goHome}
            className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium text-fg"
          >
            <Home className="size-5 text-brass" aria-hidden="true" />
            Home
          </button>
        )}
        <p className="text-sm text-muted">
          {phase === "play" && round ? (
            <>
              <span className="text-fg" data-testid="round-score">
                {liveCorrect}/{round.items.length}
              </span>
              <span className="px-2" aria-hidden="true">
                ·
              </span>
              streak {memory.streak}
            </>
          ) : (
            <>best streak {memory.bestStreak}</>
          )}
        </p>
      </header>
      {card}
      <div ref={wrapRef} className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          data-testid="globe-canvas"
          className="h-full w-full touch-none"
          aria-label="Unlabeled globe. Drag to turn the Earth, then tap your answer."
        />
        <div
          ref={labelRef}
          className="pointer-events-none absolute top-0 left-0 z-10 rounded-full bg-paper px-3 py-1 font-display text-sm text-ink opacity-0"
        >
          {highlight?.name ?? ""}
        </div>
        <div className="absolute right-3 bottom-3 flex flex-col gap-2">
          <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25)} className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-fg">
            <Plus className="size-5" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoom(0.8)} className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-fg">
            <Minus className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Show the whole Earth"
            onClick={() => {
              viewRef.current.scale = viewRef.current.base;
              kickRef.current();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-fg"
          >
            <RotateCcw className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <footer
        className="safe-b max-h-[42%] overflow-y-auto px-4"
        onPointerEnter={() => {
          if (phase === "home") setPickerEngagedSync(true);
        }}
        onPointerLeave={() => {
          if (phase === "home") setPickerEngagedSync(false);
        }}
      >
        {phase === "home" && (
          <div className="flex flex-col gap-3">
            {prefsHydrated ? (
              <QuestionsPerQuizPicker
                key="questions-per-quiz"
                value={questionsPerQuiz}
                onChange={(choice) => {
                  questionsTouched.current = true;
                  setQuestionsPerQuiz(choice);
                }}
                onEngageChange={setPickerEngagedSync}
              />
            ) : null}
            <button
              type="button"
              onClick={() => start("mixed")}
              className="h-12 rounded-full bg-brass font-medium text-brass-ink"
            >
              Start a mixed round
            </button>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {CATS.filter((cat) => cat.id !== "mixed").map((cat) => {
                const Icon = cat.icon;
                const score = accuracy(memory, poolFor(cat.id));
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => start(cat.id)}
                    className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-surface px-3 text-sm text-fg"
                  >
                    <Icon className="size-4 text-brass" aria-hidden="true" />
                    {cat.label}
                    <span className="text-muted">{score === null ? poolFor(cat.id).length : `${score}%`}</span>
                  </button>
                );
              })}
            </div>
            <p className="pb-1 text-xs text-muted">{world.items.length} places. Outlines from Natural Earth.</p>
          </div>
        )}
        {phase === "play" && round && (
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex flex-wrap gap-1" aria-hidden="true">
              {round.items.map((item, index) => {
                const turn = round.turns[index];
                const tone = turn ? (turn.ok ? "bg-good" : "bg-bad") : index === round.index ? "bg-brass" : "bg-line";
                return <span key={item.id} className={`h-1.5 w-4 rounded-full ${tone}`} />;
              })}
            </div>
            {lock ? (
              <button type="button" onClick={next} className="h-11 shrink-0 rounded-full bg-brass px-5 font-medium text-brass-ink">
                {round.index + 1 >= round.items.length ? "See score" : "Next"}
              </button>
            ) : (
              <p className="text-sm text-muted">Drag, zoom, tap</p>
            )}
          </div>
        )}
        {phase === "result" && round && (
          <div className="flex flex-col gap-2 py-3">
            {misses.length > 0 && (
              <ul className="flex flex-col gap-2">
                {misses.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setReview(item);
                        animateTo(item.anchor);
                      }}
                      className="flex h-11 w-full items-center justify-between rounded-xl bg-surface px-3 text-left text-sm"
                    >
                      <span>{item.name}</span>
                      <span className="text-muted">{eyebrow(item.kind)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2 pt-1">
              {misses.length > 0 && (
                <button type="button" onClick={() => start(round.cat, misses)} className="h-11 flex-1 rounded-full bg-surface text-sm text-fg">
                  Practice misses
                </button>
              )}
              <button type="button" onClick={() => start(round.cat)} className="h-11 flex-1 rounded-full bg-brass text-sm font-medium text-brass-ink">
                New round
              </button>
            </div>
          </div>
        )}
      </footer>
    </main>
  );
}
