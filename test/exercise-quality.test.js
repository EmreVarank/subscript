import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildExerciseGroups } from "../src/exercise-quality.js";

const sentence = (text, blankIndexes = [], start = 1) => ({ text, blankIndexes, start, end: start + 0.5 });
const group = (start, ...sentences) => ({ start, end: start + 2, sentences });
const targets = (part) => part.sentences.flatMap(({ text, blankIndexes }) =>
  blankIndexes.map((index) => text.split(" ")[index].toLowerCase().replace(/[^\p{L}']/gu, ""))
);

test("excludes short, filler-only and repeated short lines without rewriting transcript identities", () => {
  const parts = [
    group(1, sentence("Let’s go!", [0], 1)),
    group(3, sentence("Let’s go!", [0], 3), sentence("LET'S GO.", [0], 4)),
    group(5, sentence("Uh, uh, oh, yeah.", [0, 1, 2, 3], 5)),
    group(7, sentence("We need enough context.", [1, 3], 7)),
  ];
  const saved = structuredClone(parts);
  const output = buildExerciseGroups(parts);
  assert.deepEqual(output.map((part) => part.exerciseExclusionReason), ["too-short", "too-short", "too-short", null]);
  assert.deepEqual(output.map((part) => part.start), parts.map((part) => part.start));
  assert.equal(output[1].sentences.length, 2);
  assert.equal(output[1].sentences[1].text, "LET'S GO.");
  assert.deepEqual(targets(output[3]), ["need", "context"]);
  assert.deepEqual(parts, saved);
});

test("keeps useful authored alternatives; does not repeat targets within two visible preceding parts", () => {
  const output = buildExerciseGroups([
    group(1, sentence("We need vengeance today.", [2], 1)),
    group(3, sentence("Let’s go.", [0], 3)),
    group(5, sentence("Your vengeance won't help.", [1, 3], 5)),
    group(7, sentence("Vengeance means something important.", [0], 7)),
    group(9, sentence("Vengeance is never enough.", [0], 9)),
  ]);
  assert.deepEqual(targets(output[0]), ["vengeance"]);
  assert.deepEqual(targets(output[2]), ["won't", "help"]); // "help" preserved while another word fills the repeated blank
  assert.deepEqual(targets(output[3]), ["important"]);
  assert.deepEqual(targets(output[4]), ["vengeance"]); // first playable occurrence has now aged out
});

test("deduplicates targets across all sentences in one part and ignores bad indices/filler", () => {
  const output = buildExerciseGroups([
    group(1, sentence("Say mouth to mouth again.", [1, 3, 99], 1),
      sentence("Open your mouth, Michael.", [2, 3], 2)),
  ]);
  const targetWords = targets(output[0]);
  assert.equal(targetWords.filter((w) => w === "mouth").length, 1);
  assert.ok(targetWords.includes("michael"));
  assert.equal(new Set(targetWords).size, targetWords.length);
});

test("chooses a meaningful target for blankless dialogue or excludes it explicitly", () => {
  const output = buildExerciseGroups([
    group(1, sentence("We need enough context.", [], 1)),
    group(3, sentence("He and she are there.", [], 3)),
    group(5, sentence("A useful choice is available.", [0], 5)),
  ]);
  assert.equal(targets(output[0]).length, 1);
  assert.equal(output[1].exerciseExclusionReason, "no-target");
  assert.equal(targets(output[2])[0], "available");
});

test("allows at most one repeated target only when no fresh meaningful target exists", () => {
  const output = buildExerciseGroups([
    group(1, sentence("This is our evidence.", [3], 1)),
    group(3, sentence("That is the evidence.", [3], 3)),
    group(5, sentence("This evidence proves it.", [1], 5)),
  ]);
  assert.deepEqual(output.map(targets), [["evidence"], ["evidence"], ["proves"]]);
});

test("honors curated exclusions by persisted flag, source index or start time", () => {
  const groups = [1, 3, 5, 7, 9].map((start) => group(start, sentence("This text has context.", [3], start)));
  groups[0].excludeFromPractice = true;
  groups[1].exerciseExcluded = true;
  const output = buildExerciseGroups(groups, { excludeIndexes: [2], excludeStartTimes: [7.01] });
  assert.deepEqual(output.map((part) => part.exerciseExclusionReason), ["manual", "manual", "manual", "manual", null]);
  assert.deepEqual(output.map((part) => part.start), [1, 3, 5, 7, 9]);
});

test("published examples have stable positions and never leave an eligible part without a target", () => {
  for (const file of ["the-office", "breaking-bad", "hello-clarice", "wicked"]) {
    const { groups } = JSON.parse(readFileSync(new URL(`../content/clips/${file}.json`, import.meta.url)));
    const output = buildExerciseGroups(groups);
    assert.deepEqual(output.map((part) => part.start), groups.map((part) => part.start));
    assert.ok(output.every((part) => part.exerciseExcluded || targets(part).length));
    if (file === "the-office") {
      assert.equal(output[23].exerciseExcluded, true); // the two "Let's go!" lines
      assert.equal(output[35].exerciseExcluded, true); // 9-1-1 has no exercise target
    }
  }
});
