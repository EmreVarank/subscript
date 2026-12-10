import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

test("practice keeps source IDs through exclusions and never completes an empty clip", async () => {
  const elements = new Map();
  const storage = new Map();
  const timers = [];
  const noOp = () => {};
  const classList = { add: noOp, remove: noOp, toggle: noOp };
  const getElementById = (id) => {
    if (!elements.has(id)) {
      elements.set(id, { style: { setProperty: noOp }, classList, addEventListener: noOp, replaceChildren: noOp });
    }
    return elements.get(id);
  };
  const tiles = [{ dataset: { word: "word" }, querySelectorAll: () => [
    { value: "word", dataset: { expected: "word" }, classList }
  ], classList }];
  const context = vm.createContext({
    assert, timers, URL, URLSearchParams,
    document: {
      getElementById, querySelector: () => null, addEventListener: noOp,
      querySelectorAll: (selector) => selector === ".word-tiles-group" ? tiles : [],
    },
    window: { location: { pathname: "/ogren" }, addEventListener: noOp },
    localStorage: {
      setItem: (key, value) => storage.set(key, value),
      getItem: (key) => storage.get(key) ?? null,
    },
    setTimeout: (callback) => timers.push(callback),
  });
  const script = readFileSync(new URL("../public/app.js", import.meta.url), "utf8").split("// ─── Boot")[0];
  await vm.runInContext(`${script}
    (async () => {
      const writes = new Map();
      const playable = [1,4,7].map(sourceGroupIndex => ({
        sourceGroupIndex, start: sourceGroupIndex, end: sourceGroupIndex + 1,
        sentences: [{ text: "This is a word", blankIndexes: [3] }],
      }));
      initYouTube = () => {};
      showAppNotice = () => {};
      authToken = "test";
      apiRequest = async (path, options) => {
        if (options?.method === "POST") { writes.set(path, JSON.parse(options.body)); return {}; }
        if (path === "/api/progress/practice") return { progress: [
          {group_index: 0, completed: true}, {group_index: 1, completed: true}, {group_index: 4, completed: true}
        ] };
        return { title: "Practice", youtubeId: "test", groups: path.endsWith("/empty") ? [] : playable };
      };

      localStorage.setItem("subscript_last_group_practice", "3");
      await loadClip("practice");
      assert.equal($("stepCount").textContent, "3 / 3");
      assert.equal($("progressFill").style.width, \`\${2 / 3 * 100}%\`);
      assert.equal(localStorage.getItem("subscript_last_group_practice"), "7");
      await saveStudyItem("sentence", "This is a word");
      checkAnswer();
      for (const path of ["/api/saved-items", "/api/progress", "/api/review-items/complete"]) {
        assert.equal(writes.get(path)?.groupIndex, 7);
      }

      await loadClip("empty");
      assert.equal($("stepCount").textContent, "0 / 0");
      assert.equal($("progressFill").style.width, "0%");
      assert.equal($("practiceEmptyState").hidden, false);
      assert.equal($("practiceAnswerCard").hidden, true);
      checkAnswer();
      timers[0]();
      assert.equal(writes.get("/api/progress").clipId, "practice");
      assert.equal($("stepCount").textContent, "0 / 0");
      assert.equal(localStorage.getItem("subscript_last_clip"), "practice");
      await loadClip("practice");
      assert.equal($("practiceEmptyState").hidden, true);
      assert.equal($("practiceAnswerCard").hidden, false);
    })()
  `, context);
});
