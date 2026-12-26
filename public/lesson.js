// Lesson rules without any page access, shared by app.js and the tests.
globalThis.subscriptLesson = (() => {
  const LONGEST_SINGLE_SECTION = 12;
  const SECTION_SIZE = 10;

  // Long clips are split into sections of nearly equal length.
  function sections(total) {
    const count = total <= LONGEST_SINGLE_SECTION ? 1 : Math.ceil(total / SECTION_SIZE);
    return Array.from({ length: count }, (_, i) => ({
      start: Math.round(i * total / count),
      end: Math.round((i + 1) * total / count)
    }));
  }

  function sectionAt(total, group) {
    const list = sections(total);
    const index = list.findIndex(({ end }) => group < end);
    return { index, count: list.length, ...list[index], part: group - list[index].start + 1 };
  }

  // `saved` is the raw localStorage value: null when this device has none.
  function startGroup({ saved, completed, total, furthest }) {
    let firstUnfinished = 0;
    while (completed.has(firstUnfinished)) firstUnfinished++;
    const finished = firstUnfinished >= total;
    const place = /^\d+$/.test(saved ?? "") ? Number(saved) : -1;
    if (place >= 0 && place <= furthest && (finished || !completed.has(place))) return place;
    return finished ? total - 1 : firstUnfinished;
  }

  function checkWords(words) {
    return words.map(({ actual, expected }) => {
      if (actual.some((letter) => !letter)) return "empty";
      return actual.join("") === expected.join("") ? "right" : "wrong";
    });
  }

  return { sections, sectionAt, startGroup, checkWords };
})();
