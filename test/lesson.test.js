import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/lesson.js";

const { sections, sectionAt, startGroup, checkWords } = globalThis.subscriptLesson;

test("sections cover every part once and stay close to ten parts", () => {
  for (let total = 1; total <= 200; total++) {
    const list = sections(total);
    assert.equal(list[0].start, 0);
    assert.equal(list.at(-1).end, total);
    list.forEach((section, i) => {
      if (i) assert.equal(section.start, list[i - 1].end);
      const size = section.end - section.start;
      assert.ok(size <= 12, `${total}: ${size}`);
      if (total > 12) assert.ok(size >= 6, `${total}: ${size}`);
    });
  }
  assert.equal(sections(12).length, 1);
  assert.deepEqual(sections(50).map((s) => s.end - s.start), [10, 10, 10, 10, 10]);
});

test("a part knows its section and its number inside it", () => {
  assert.deepEqual(sectionAt(50, 0), { index: 0, count: 5, start: 0, end: 10, part: 1 });
  assert.deepEqual(sectionAt(50, 23), { index: 2, count: 5, start: 20, end: 30, part: 4 });
});

test("a device without a saved place opens the first unfinished part", () => {
  const completed = new Set([0, 1, 2, 3]);
  assert.equal(startGroup({ saved: null, completed, total: 50, furthest: 4 }), 4);
  assert.equal(startGroup({ saved: "", completed, total: 50, furthest: 4 }), 4);
});

test("a saved place is used only while that part still needs work", () => {
  const completed = new Set([0, 1, 3]);
  assert.equal(startGroup({ saved: "4", completed, total: 50, furthest: 4 }), 4);
  assert.equal(startGroup({ saved: "1", completed, total: 50, furthest: 4 }), 2);
  assert.equal(startGroup({ saved: "30", completed, total: 50, furthest: 4 }), 2);
  assert.equal(startGroup({ saved: "abc", completed, total: 50, furthest: 4 }), 2);
});

test("a finished clip reopens where the learner left it", () => {
  const completed = new Set([0, 1, 2]);
  assert.equal(startGroup({ saved: "1", completed, total: 3, furthest: 2 }), 1);
  assert.equal(startGroup({ saved: null, completed, total: 3, furthest: 2 }), 2);
});

test("only words that are completely filled are judged", () => {
  assert.deepEqual(checkWords([
    { actual: ["f", "i", "x"], expected: ["f", "i", "x"] },
    { actual: ["g", "o"], expected: ["n", "o"] },
    { actual: ["t", ""], expected: ["t", "o"] },
    { actual: ["", ""], expected: ["m", "e"] }
  ]), ["right", "wrong", "empty", "empty"]);
});
