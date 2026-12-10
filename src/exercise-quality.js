// Project a stored transcript onto a learner exercise without changing its identity.
const WORD_PATTERN = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;
const ANSWER_PATTERN = /^[\p{L}]+(?:'[\p{L}]+)*$/u;
const STATIC_PUNCT = /^[.,!?;:'"()[\]“”‘’]+|[.,!?;:'"()[\]“”‘’]+$/gu;
const FILLERS = /^(?:a+h+|e+h+|h+m+|m+h+m+|m{2,}|o+h+|u+(?:h+|m+)|(?:d[ae]|[ln]a)(?:-(?:d[ae]|[ln]a|a))+)$/u;
const ACKNOWLEDGEMENTS = new Set(["yeah", "okay", "ok", "yep", "yes", "no", "right"]);
const NON_TARGETS = new Set(
  "a an and are as at be been being but by did do does for from had has have he her him his i if in is it its me my no not of on or our she so than that the their them there they this to uh us was we were what when where which who why will with yes you your i'm you're we're they're i've you've we've it's that's what's let's something anything everything nothing somebody anybody everybody nobody someone anyone everyone no-one yeah yep okay ok".split(" ")
);
const MENTION_TAG = /^\s*(?:\[[^\]]*\]|\([^)]*\)|[♪♫\s])+(?:\s|$)/u;

function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().replace(/[’‘]/gu, "'");
}

function transcriptWords(text) {
  const words = (normalize(text).replace(MENTION_TAG, "").match(WORD_PATTERN) ?? [])
    .filter((word) => !FILLERS.test(word));
  if (words.every((word) => ACKNOWLEDGEMENTS.has(word))) return [];
  return words.filter((word, index) => !ACKNOWLEDGEMENTS.has(word) || words[index - 1] !== word);
}

function tokenKey(token) {
  const word = normalize(token).replace(STATIC_PUNCT, "");
  return ANSWER_PATTERN.test(word) ? word : "";
}

function sentenceData(sentences) {
  const seenSignatures = new Set();
  return sentences.map((sentence) => {
    const text = String(sentence.text ?? "");
    const words = transcriptWords(text);
    const signature = words.join(" ");
    const duplicate = signature !== "" && seenSignatures.has(signature);
    if (signature) seenSignatures.add(signature);
    // Keep array indexes aligned with the learner and admin renderers.
    const tokens = text.split(" ").map(tokenKey);
    const original = [...new Set(Array.isArray(sentence.blankIndexes) ? sentence.blankIndexes : [])];
    return { sentence, words: duplicate ? [] : words, tokens, original };
  });
}

function targetOptions(data) {
  return data.flatMap(({ words, tokens, original }, sentenceIndex) => {
    if (words.length === 0) return [];
    return tokens.flatMap((word, tokenIndex) => {
      if (!word || FILLERS.test(word) || NON_TARGETS.has(word)) return [];
      if (word.replace(/'/gu, "").length < 2) return [];
      return [{ sentenceIndex, tokenIndex, word, existing: original.includes(tokenIndex) }];
    });
  });
}

function addTarget(target, selected, used) {
  selected[target.sentenceIndex].push(target.tokenIndex);
  used.add(target.word);
}

function project(group, reason, selected) {
  return {
    ...group,
    exerciseExcluded: reason !== null,
    exerciseExclusionReason: reason,
    sentences: (group.sentences ?? []).map((sentence, index) => ({
      ...sentence,
      blankIndexes: reason === null ? selected[index].sort((a, b) => a - b) : [],
    })),
  };
}

/**
 * Keep the source array, timestamps and sentence positions stable. Excluded
 * groups remain available for transcript/progress lookups; do not render them as
 * exercises. Curated start times match to 0.01s, as stored by transcription.
 */
export function buildExerciseGroups(groups, { excludeIndexes = [], excludeStartTimes = [] } = {}) {
  const manualIndexes = new Set(excludeIndexes);
  const manualStarts = excludeStartTimes.filter(Number.isFinite);
  const previous = [];
  return groups.map((group, index) => {
    if (group.excludeFromPractice === true || group.exerciseExcluded === true
      || manualIndexes.has(index) || manualStarts.some((start) => Math.abs(start - group.start) <= 0.010000001)) {
      return project(group, "manual", []);
    }

    const data = sentenceData(group.sentences ?? []);
    if (data.reduce((count, sentence) => count + sentence.words.length, 0) < 4) {
      return project(group, "too-short", []);
    }
    const targets = targetOptions(data);
    if (targets.length === 0) return project(group, "no-target", []);

    // Only visible prior parts should count towards the pedagogical cooldown.
    const recent = new Set(previous.flatMap((part) => [...part]));
    const used = new Set();
    const selected = data.map(() => []);
    const preferred = targets.filter(({ existing }) => existing);

    // Preserve every viable authored target before using replacements. Targets
    // due to duplicates, filler or out-of-range indexes are ignored.
    for (const target of preferred) {
      if (!recent.has(target.word) && !used.has(target.word)) addTarget(target, selected, used);
    }

    // Refill each sentence up to its authored count, without consuming a
    // vocabulary item already used elsewhere in this part.
    for (const [sentenceIndex, entry] of data.entries()) {
      const desired = entry.original.length;
      const candidates = targets
        .filter((target) => target.sentenceIndex === sentenceIndex)
        .sort((left, right) => right.word.length - left.word.length || left.tokenIndex - right.tokenIndex);
      for (const target of candidates) {
        if (selected[sentenceIndex].length >= desired) break;
        if (!recent.has(target.word) && !used.has(target.word)) addTarget(target, selected, used);
      }
    }

    // A part must have a usable answer. Prefer any fresh meaningful candidate,
    // even on a previously unblanked sentence; allow one repeat only if none
    // exists. Filler and grammatical stop words are excluded from all paths.
    if (used.size === 0) {
      const fresh = targets.filter((target) => !recent.has(target.word));
      const pool = fresh.length ? fresh : targets;
      const target = pool.find(({ existing }) => existing) ?? pool[0];
      addTarget(target, selected, used);
    }

    previous.push(used);
    if (previous.length > 2) previous.shift();
    return project(group, null, selected);
  });
}
