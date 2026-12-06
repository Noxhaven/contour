import { describe, expect, it } from "vitest";
import { world, type Item } from "@/lib/globe";
import {
  EMPTY,
  accuracy,
  availableQuestionOptions,
  clampQuestionsChoice,
  PICKER_QUESTION_OPTIONS,
  makeItems,
  maxQuestionsForCat,
  parseMemory,
  loadQuestionsPerQuiz,
  parseQuestionsPerQuiz,
  poolFor,
  recordAnswer,
  recordReveal,
  recordRoundDone,
  resolveQuestionCount,
  resultLine,
  weightOf,
  weightedSample,
  type Memory,
} from "@/lib/quiz";

const mk = (id: string, kind: Item["kind"] = "country"): Item => ({ id, kind, name: id, label: id, anchor: [0, 0] });
const A = mk("a");
const B = mk("b");

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe("recordAnswer", () => {
  it("a right answer adds a correct, extends the streak and the best streak", () => {
    const m1 = recordAnswer(EMPTY, A, true);
    const m2 = recordAnswer(m1, B, true);
    expect(m2.byId.a).toEqual({ c: 1, w: 0 });
    expect(m2.streak).toBe(2);
    expect(m2.bestStreak).toBe(2);
  });

  it("a wrong answer adds a miss, resets the streak and keeps the best streak", () => {
    const m = recordAnswer(recordAnswer(recordAnswer(EMPTY, A, true), A, true), A, false);
    expect(m.byId.a).toEqual({ c: 2, w: 1 });
    expect(m.streak).toBe(0);
    expect(m.bestStreak).toBe(2);
  });

  it("does not change the memory it was given", () => {
    const before = JSON.stringify(EMPTY);
    recordAnswer(EMPTY, A, true);
    expect(JSON.stringify(EMPTY)).toBe(before);
  });
});

describe("recordReveal", () => {
  it("Don't know counts as a miss and breaks the streak", () => {
    const m = recordReveal(recordAnswer(EMPTY, A, true), A);
    expect(m.byId.a).toEqual({ c: 1, w: 1 });
    expect(m.streak).toBe(0);
    expect(m.bestStreak).toBe(1);
  });
});

describe("recordRoundDone", () => {
  it("counts finished rounds", () => {
    expect(recordRoundDone(recordRoundDone(EMPTY)).rounds).toBe(2);
  });
});

describe("accuracy", () => {
  it("is null when nothing was answered", () => {
    expect(accuracy(EMPTY, [A, B])).toBeNull();
  });

  it("is correct / (correct + wrong) over the chosen items only", () => {
    let m: Memory = EMPTY;
    m = recordAnswer(m, A, true);
    m = recordAnswer(m, A, true);
    m = recordAnswer(m, A, false);
    m = recordAnswer(m, B, false);
    expect(accuracy(m, [A])).toBe(67);
    expect(accuracy(m, [A, B])).toBe(50);
    expect(accuracy(m, [mk("never-seen")])).toBeNull();
  });
});

describe("resultLine", () => {
  it("is clean on a perfect round", () => expect(resultLine(10, 10)).toBe("Clean round."));
  it("is solid from 70% up", () => {
    expect(resultLine(7, 10)).toMatch(/^Solid/);
    expect(resultLine(9, 10)).toMatch(/^Solid/);
  });
  it("prompts a review below 70%", () => {
    expect(resultLine(6, 10)).toMatch(/^Tap a miss/);
    expect(resultLine(0, 10)).toMatch(/^Tap a miss/);
  });
  it("rounds the 70% line up for short rounds", () => {
    expect(resultLine(7, 10)).toMatch(/^Solid/);
    expect(resultLine(3, 4)).toMatch(/^Solid/);
    expect(resultLine(2, 4)).toMatch(/^Tap a miss/);
  });
});

describe("parseMemory", () => {
  it("returns an empty memory for missing, broken or wrong-shaped data", () => {
    expect(parseMemory(null)).toBe(EMPTY);
    expect(parseMemory("{not json")).toBe(EMPTY);
    expect(parseMemory("42")).toBe(EMPTY);
    expect(parseMemory("{}")).toBe(EMPTY);
  });

  it("round-trips a saved memory and fills missing counters with 0", () => {
    const saved = recordAnswer(EMPTY, A, true);
    expect(parseMemory(JSON.stringify(saved))).toEqual(saved);
    expect(parseMemory('{"byId":{"a":{"c":1,"w":0}}}')).toEqual({ byId: { a: { c: 1, w: 0 } }, bestStreak: 0, streak: 0, rounds: 0 });
  });

  it("rejects non-object byId payloads (arrays, primitives, null)", () => {
    expect(parseMemory('{"byId":[]}')).toBe(EMPTY);
    expect(parseMemory('{"byId":"oops"}')).toBe(EMPTY);
    expect(parseMemory('{"byId":123}')).toBe(EMPTY);
    expect(parseMemory('{"byId":true}')).toBe(EMPTY);
  });

  it("drops malformed, negative, fractional, or prototype-polluting stat entries", () => {
    const payload = JSON.stringify({
      byId: {
        a: { c: 2, w: 1 },
        badType: { c: "2", w: 0 },
        neg: { c: 1, w: -3 },
        frac: { c: 1.5, w: 0 },
        missing: { c: 1 },
        nullEntry: null,
        arr: [1, 2],
      },
      bestStreak: "bad",
      streak: -4,
      rounds: 2.5,
    });
    const parsed = parseMemory(payload);
    expect(parsed).toEqual({
      byId: { a: { c: 2, w: 1 } },
      bestStreak: 0,
      streak: 0,
      rounds: 0,
    });
    const protoParsed = parseMemory('{"byId":{"__proto__":{"c":1,"w":0},"constructor":{"c":1,"w":0},"a":{"c":1,"w":0}}}');
    expect(Object.keys(protoParsed.byId)).toEqual(["a"]);
    expect(Object.getPrototypeOf(protoParsed.byId)).toBe(Object.prototype);
  });

  it("drops corrupt stats so sampling never sees NaN weights", () => {
    expect(parseMemory('{"byId":{"a":{"c":"x","w":0}}}')).toEqual(EMPTY);
    expect(parseMemory('{"byId":{"a":{"c":1,"w":NaN}}}')).toEqual({ byId: {}, bestStreak: 0, streak: 0, rounds: 0 });
    expect(parseMemory('{"byId":{"good":{"c":2,"w":1},"bad":{"c":-1,"w":0}}}')).toEqual({
      byId: { good: { c: 2, w: 1 } },
      bestStreak: 0,
      streak: 0,
      rounds: 0,
    });
    const m = parseMemory('{"byId":{"a":{"c":1,"w":0}},"bestStreak":null,"streak":-3,"rounds":"nope"}');
    expect(m).toEqual({ byId: { a: { c: 1, w: 0 } }, bestStreak: 0, streak: 0, rounds: 0 });
    expect(weightedSample([A, B], m, 1, () => 0)).toEqual([A]);
  });

  it("keeps weights positive and finite and bestStreak >= streak for arbitrary corrupt inputs", () => {
    const corrupt = [
      '{"byId":{"a":{"c":1,"w":"bad"},"b":{"c":1,"w":-10}}}',
      '{"byId":{"a":{"c":null,"w":null}}}',
      '{"byId":{},"streak":4,"bestStreak":1}',
    ];
    for (const raw of corrupt) {
      const m = parseMemory(raw);
      expect(m.bestStreak).toBeGreaterThanOrEqual(m.streak);
      for (const item of [A, B]) {
        const w = weightOf(m, item);
        expect(Number.isFinite(w) && w > 0).toBe(true);
      }
      expect(weightedSample([A, B], m, 2, seq(0.1, 0.9))).toHaveLength(2);
    }
  });
});

describe("weightedSample", () => {
  it("weights unseen items 1.7 and adds 2 per miss", () => {
    expect(weightOf(EMPTY, A)).toBe(1.7);
    const m = recordAnswer(recordAnswer(EMPTY, A, false), A, false);
    expect(weightOf(m, A)).toBe(5);
    expect(weightOf(recordAnswer(EMPTY, A, true), A)).toBe(1);
  });

  it("returns unique items, never more than asked or available", () => {
    const pool = ["a", "b", "c", "d"].map((id) => mk(id));
    const out = weightedSample(pool, EMPTY, 3, seq(0.1, 0.9, 0.5));
    expect(new Set(out.map((i) => i.id)).size).toBe(3);
    expect(weightedSample(pool, EMPTY, 10).length).toBe(4);
    expect(weightedSample([], EMPTY, 3)).toEqual([]);
  });

  it("favours items you keep missing", () => {
    const pool = [A, B];
    let m: Memory = EMPTY;
    for (let i = 0; i < 6; i++) m = recordAnswer(m, B, false);
    for (let i = 0; i < 6; i++) m = recordAnswer(m, A, true);
    expect(weightedSample(pool, m, 1, () => 0.2)[0].id).toBe("b");
    expect(weightedSample(pool, m, 1, () => 0.01)[0].id).toBe("a");
  });
});

describe("parseQuestionsPerQuiz", () => {
  it("defaults invalid or missing values to 10", () => {
    expect(loadQuestionsPerQuiz(null)).toBe(10);
    expect(loadQuestionsPerQuiz("")).toBe(10);
    expect(parseQuestionsPerQuiz(null)).toBe(10);
    expect(parseQuestionsPerQuiz("")).toBe(10);
    expect(parseQuestionsPerQuiz("99")).toBe(10);
    expect(parseQuestionsPerQuiz('{"n":7}')).toBe(10);
    expect(parseQuestionsPerQuiz("7")).toBe(10);
  });

  it("accepts standard counts and All", () => {
    expect(parseQuestionsPerQuiz("5")).toBe(5);
    expect(parseQuestionsPerQuiz("10")).toBe(10);
    expect(parseQuestionsPerQuiz(JSON.stringify(15))).toBe(15);
    expect(parseQuestionsPerQuiz('"all"')).toBe("all");
    expect(parseQuestionsPerQuiz(JSON.stringify("all"))).toBe("all");
  });
});

describe("question count helpers", () => {
  it("shows seven stable picker values on home", () => {
    expect(PICKER_QUESTION_OPTIONS).toEqual([5, 10, 15, 20, 25, 30, "all"]);
  });

  it("hides picker steps above the topic pool", () => {
    expect(availableQuestionOptions(5)).toEqual([5, "all"]);
    expect(availableQuestionOptions(12)).toEqual([5, 10, "all"]);
    expect(availableQuestionOptions(100)).toEqual([5, 10, 15, 20, 25, 30, "all"]);
  });

  it("clamps a stored choice to the topic", () => {
    expect(clampQuestionsChoice(30, 5)).toBe(5);
    expect(clampQuestionsChoice(10, 200)).toBe(10);
    expect(clampQuestionsChoice("all", 5)).toBe("all");
  });

  it("resolves All to the full pool without repeats in the round", () => {
    const n = resolveQuestionCount("all", "oceans");
    expect(n).toBe(maxQuestionsForCat("oceans"));
    const round = makeItems("oceans", EMPTY, world.items, Math.random, n);
    expect(round).toHaveLength(n);
    expect(new Set(round.map((i) => i.id)).size).toBe(n);
  });

  it("builds exactly N questions for a category", () => {
    const items = makeItems("countries", EMPTY, world.items, Math.random, 5);
    expect(items).toHaveLength(5);
    expect(new Set(items.map((i) => i.id)).size).toBe(5);
  });
});

describe("makeItems", () => {
  it("builds a 10-question round for a normal category with no repeats", () => {
    const items = makeItems("countries", EMPTY);
    expect(items).toHaveLength(10);
    expect(items.every((i) => i.kind === "country")).toBe(true);
    expect(new Set(items.map((i) => i.id)).size).toBe(10);
  });

  it("mountains mix ranges and peaks only", () => {
    const pool = poolFor("mountains");
    expect(pool.length).toBeGreaterThan(0);
    expect(pool.every((i) => i.kind === "range" || i.kind === "peak")).toBe(true);
  });

  it("oceans round is capped at the 5 oceans that exist", () => {
    expect(makeItems("oceans", EMPTY)).toHaveLength(5);
  });

  it("mixed rounds cover ten kinds in a fixed order with no repeats", () => {
    const items = makeItems("mixed", EMPTY);
    expect(items.map((i) => i.kind)).toEqual(["country", "river", "sea", "volcano", "lake", "peak", "ocean", "range", "continent", "country"]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it("every category has something to ask", () => {
    for (const cat of ["mixed", "continents", "oceans", "seas", "countries", "rivers", "lakes", "mountains", "volcanoes"] as const) {
      expect(makeItems(cat, EMPTY).length).toBeGreaterThan(0);
    }
    expect(world.items.length).toBeGreaterThan(300);
  });
});
