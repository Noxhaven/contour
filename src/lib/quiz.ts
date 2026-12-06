import { world, type Item, type Kind } from "@/lib/globe";

export type CatId =
  | "mixed"
  | "continents"
  | "oceans"
  | "seas"
  | "countries"
  | "rivers"
  | "lakes"
  | "mountains"
  | "volcanoes";

export type Stat = { c: number; w: number };

export type Memory = {
  byId: Record<string, Stat>;
  bestStreak: number;
  streak: number;
  rounds: number;
};

export const EMPTY: Memory = { byId: {}, bestStreak: 0, streak: 0, rounds: 0 };
export const STORAGE_KEY = "contour-earth-v1";

export const QUESTION_COUNT_OPTIONS = [5, 10, 15, 20, 25, 30] as const;
export type QuestionCountOption = (typeof QUESTION_COUNT_OPTIONS)[number];
export type QuestionsChoice = QuestionCountOption | "all";
/** Full wheel list shown on home (always seven entries). */
export const PICKER_QUESTION_OPTIONS: QuestionsChoice[] = [...QUESTION_COUNT_OPTIONS, "all"];
export const DEFAULT_QUESTION_COUNT: QuestionCountOption = 10;
export const QUESTIONS_PER_QUIZ_KEY = "contour-questions-per-quiz-v1";

export type Rng = () => number;

export function kindsFor(cat: CatId): Kind[] | "all" {
  switch (cat) {
    case "mixed":
      return "all";
    case "continents":
      return ["continent"];
    case "oceans":
      return ["ocean"];
    case "seas":
      return ["sea"];
    case "countries":
      return ["country"];
    case "rivers":
      return ["river"];
    case "lakes":
      return ["lake"];
    case "mountains":
      return ["range", "peak"];
    case "volcanoes":
      return ["volcano"];
  }
}

export function poolFor(cat: CatId, items: Item[] = world.items): Item[] {
  const kinds = kindsFor(cat);
  if (kinds === "all") return items;
  return items.filter((item) => kinds.includes(item.kind));
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseStat(value: unknown): Stat | null {
  if (!isPlainRecord(value)) return null;
  const c = nonNegInt(value.c);
  const w = nonNegInt(value.w);
  if (c === null || w === null) return null;
  return { c, w };
}

/** Parse what was saved in localStorage. Anything unusable becomes an empty memory. */
export function parseMemory(raw: string | null): Memory {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed) || !isPlainRecord(parsed.byId)) return EMPTY;
    const byId: Record<string, Stat> = {};
    for (const [id, entry] of Object.entries(parsed.byId)) {
      if (UNSAFE_KEYS.has(id)) continue;
      const stat = parseStat(entry);
      if (stat) byId[id] = stat;
    }
    const streak = nonNegInt(parsed.streak) ?? 0;
    const bestStreak = Math.max(nonNegInt(parsed.bestStreak) ?? 0, streak);
    const rounds = nonNegInt(parsed.rounds) ?? 0;
    return { byId, bestStreak, streak, rounds };
  } catch {
    return EMPTY;
  }
}

export function weightOf(memory: Memory, item: Item) {
  const stat = memory.byId[item.id];
  if (!stat) return 1.7;
  return 1 + stat.w * 2;
}

export function weightedSample(pool: Item[], memory: Memory, count: number, rng: Rng = Math.random) {
  const bag = [...pool];
  const picked: Item[] = [];
  while (picked.length < count && bag.length) {
    const weights = bag.map((item) => weightOf(memory, item));
    let r = rng() * weights.reduce((sum, w) => sum + w, 0);
    let index = 0;
    for (; index < bag.length; index++) {
      r -= weights[index];
      if (r <= 0) break;
    }
    index = Math.min(index, bag.length - 1);
    picked.push(bag.splice(index, 1)[0]);
  }
  return picked;
}

const MIXED_ORDER: Kind[] = ["country", "river", "sea", "volcano", "lake", "peak", "ocean", "range", "continent", "country"];

/** How many questions a category can fill at most (mixed = one per kind slot). */
export function maxQuestionsForCat(cat: CatId, items: Item[] = world.items): number {
  if (cat === "mixed") {
    let slots = 0;
    for (const kind of MIXED_ORDER) {
      if (items.some((item) => item.kind === kind)) slots++;
    }
    return slots;
  }
  return poolFor(cat, items).length;
}

export function isQuestionCountOption(value: number): value is QuestionCountOption {
  return (QUESTION_COUNT_OPTIONS as readonly number[]).includes(value);
}

/** Options to show in the picker for a topic (numeric steps at or below max, plus All). */
export function availableQuestionOptions(maxPool: number): QuestionsChoice[] {
  if (maxPool <= 0) return [DEFAULT_QUESTION_COUNT];
  const nums = QUESTION_COUNT_OPTIONS.filter((n) => n <= maxPool);
  if (nums.length === 0) return ["all"];
  return [...nums, "all"];
}

/** Parse saved questions-per-quiz preference; invalid values become the default (10). */
export function parseQuestionsPerQuiz(raw: string | null | undefined): QuestionsChoice {
  if (raw === null || raw === undefined) return DEFAULT_QUESTION_COUNT;
  const trimmed = raw.trim();
  if (trimmed === "") return DEFAULT_QUESTION_COUNT;
  let value: unknown = trimmed;
  try {
    value = JSON.parse(trimmed);
  } catch {
    value = trimmed;
  }
  if (value === "all") return "all";
  if (typeof value === "number" && isQuestionCountOption(value)) return value;
  if (typeof value === "string") {
    if (value === "all") return "all";
    const n = Number(value);
    if (Number.isInteger(n) && isQuestionCountOption(n)) return n;
  }
  return DEFAULT_QUESTION_COUNT;
}

/** Load preference when opening the app: no saved key always means default (10). */
export function loadQuestionsPerQuiz(raw: string | null): QuestionsChoice {
  if (raw === null || raw.trim() === "") return DEFAULT_QUESTION_COUNT;
  return parseQuestionsPerQuiz(raw);
}

/** Snap a stored choice to something valid for the topic pool size. */
export function clampQuestionsChoice(choice: QuestionsChoice, maxPool: number): QuestionsChoice {
  if (maxPool <= 0) return DEFAULT_QUESTION_COUNT;
  const options = availableQuestionOptions(maxPool);
  if (choice === "all" && options.includes("all")) return "all";
  if (typeof choice === "number") {
    if (options.includes(choice)) return choice;
    const nums = options.filter((o): o is QuestionCountOption => typeof o === "number");
    if (nums.length) return nums[nums.length - 1];
  }
  if (options.includes(DEFAULT_QUESTION_COUNT)) return DEFAULT_QUESTION_COUNT;
  const first = options[0];
  return typeof first === "number" ? first : DEFAULT_QUESTION_COUNT;
}

/** Turn picker choice + category into how many items to draw. */
export function resolveQuestionCount(choice: QuestionsChoice, cat: CatId, items: Item[] = world.items): number {
  const maxPool = maxQuestionsForCat(cat, items);
  if (maxPool <= 0) return 0;
  if (choice === "all") return maxPool;
  return Math.min(choice, maxPool);
}

export function makeItems(
  cat: CatId,
  memory: Memory,
  items: Item[] = world.items,
  rng: Rng = Math.random,
  count: number = DEFAULT_QUESTION_COUNT,
): Item[] {
  if (cat === "mixed") {
    const used = new Set<string>();
    const out: Item[] = [];
    const limit = Math.min(Math.max(1, count), MIXED_ORDER.length);
    for (const kind of MIXED_ORDER) {
      if (out.length >= limit) break;
      const pool = items.filter((item) => item.kind === kind && !used.has(item.id));
      const [one] = weightedSample(pool, memory, 1, rng);
      if (!one) continue;
      used.add(one.id);
      out.push(one);
    }
    return out;
  }
  const pool = poolFor(cat, items);
  const n = Math.min(Math.max(1, count), pool.length);
  return weightedSample(pool, memory, n, rng);
}

export function accuracy(memory: Memory, items: Item[]) {
  let correct = 0;
  let wrong = 0;
  for (const item of items) {
    const stat = memory.byId[item.id];
    if (!stat) continue;
    correct += stat.c;
    wrong += stat.w;
  }
  const total = correct + wrong;
  return total ? Math.round((100 * correct) / total) : null;
}

export function recordAnswer(prev: Memory, item: Item, ok: boolean): Memory {
  const stat = prev.byId[item.id] ?? { c: 0, w: 0 };
  const streak = ok ? prev.streak + 1 : 0;
  return {
    ...prev,
    streak,
    bestStreak: Math.max(prev.bestStreak, streak),
    byId: { ...prev.byId, [item.id]: { c: stat.c + (ok ? 1 : 0), w: stat.w + (ok ? 0 : 1) } },
  };
}

export function recordReveal(prev: Memory, item: Item): Memory {
  const stat = prev.byId[item.id] ?? { c: 0, w: 0 };
  return {
    ...prev,
    streak: 0,
    byId: { ...prev.byId, [item.id]: { c: stat.c, w: stat.w + 1 } },
  };
}

export function recordRoundDone(prev: Memory): Memory {
  return { ...prev, rounds: prev.rounds + 1 };
}

export function resultLine(correct: number, total: number) {
  if (correct === total) return "Clean round.";
  if (correct >= Math.ceil(total * 0.7)) return "Solid. Spin to any miss and look again.";
  return "Tap a miss to spin the globe to it.";
}
