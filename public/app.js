// ─── Config ───────────────────────────────────────────────────────────────────
const CLIPS_CATALOG = "/api/clips";

// Sözlük eşleştirmeleri ve dinamik önbellek
const wordMeaningCache = new Map();

async function fetchMeaning(rawWord) {
  const clean = String(rawWord || "").toLowerCase().replace(/[^a-z']/g, "").trim();
  if (!clean) return "bağlamdan çıkarınız";
  if (wordMeaningCache.has(clean)) return wordMeaningCache.get(clean);

  try {
    const res = await fetch(`/api/dictionary/${encodeURIComponent(clean)}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.meaning) {
        if (data.meaning !== "bağlamdan çıkarınız") wordMeaningCache.set(clean, data.meaning);
        return data.meaning;
      }
    }
  } catch {}
  return "bağlamdan çıkarınız";
}

// ─── State ────────────────────────────────────────────────────────────────────
let groups = [];
let current = 0;       // mevcut grup indexi
let completedGroups = new Set();
let furthestGroup = 0;
let progressRevision = 0;
let pendingClipReset = null;
let clipLoadSequence = 0;
let clipLoading = false;
const HINT_LIMIT = 3;
const clipHintStates = new Map();
let activeHintState = null;
let selectedHintWord = null;
let speed = 1;
let player = null;
let playerReady = false;
let loopInterval = null;

// Oyunlaştırma & İstatistikler
let currentStreak = 0;
let maxStreak = 0;
let firstTrySuccessCount = 0;
let isCurrentPartFirstTry = true;
let currentClipDocTitle = "subscript. — İngilizce Dinleme Pratiği";

// ─── DOM helpers ──────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
let appLoaderTimer;

function setAppLoading(visible, message = "Yükleniyor…") {
  const loader = $("appLoader");
  const text = $("appLoaderText");
  if (!loader) return;
  window.clearTimeout(appLoaderTimer);
  if (text) text.textContent = message;
  if (visible) {
    loader.hidden = false;
    loader.setAttribute("aria-busy", "true");
    requestAnimationFrame(() => loader.classList.remove("is-hiding"));
    return;
  }
  loader.setAttribute("aria-busy", "false");
  loader.classList.add("is-hiding");
  appLoaderTimer = window.setTimeout(() => { loader.hidden = true; }, 220);
}
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");
const normalize = (v) =>
  String(v || "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9']/g, "")
    .trim();

// ─── Time formatting ──────────────────────────────────────────────────────────
function stamp(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ─── SVG Durum İkonları (Sidebar için profesyonel SVG'ler) ─────────────────────
const ICONS = {
  active: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`,
  done: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
  locked: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`
};

// ─── Markup Builders (Harf Harf Tile Kutuları) ────────────────────────────────

/**
 * Boşluk olan kelime için her harfe bir kutu üretir.
 */
function buildWordTilesMarkup(cleanWord, groupIndex, wordIndex) {
  const chars = cleanWord.split("");
  const tilesHtml = chars
    .map(
      (ch, charIndex) => `<input
        type="text"
        class="tile-char-input"
        maxlength="1"
        aria-label="Eksik kelime, ${chars.length} harf, ${charIndex + 1}. harf"
        autocapitalize="none"
        data-group="${groupIndex}"
        data-word="${wordIndex}"
        data-char-index="${charIndex}"
        data-expected="${escapeHtml(ch.toLowerCase())}"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
      />`
    )
    .join("");

  return `<span class="word-tiles-group" data-word="${escapeHtml(cleanWord)}" data-group="${groupIndex}" data-word-idx="${wordIndex}">
    <span class="hint-meaning-bubble" id="bubble_${groupIndex}_${wordIndex}" style="display:none;"></span>
    ${tilesHtml}
  </span>`;
}

function buildSentenceMarkup(sentence, groupIndex) {
  const tokens = sentence.text.split(" ");
  const blanks = new Set(sentence.blankIndexes);

  return tokens
    .map((word, wordIdx) => {
      const cleanWord = word.replace(/[.,!?;:'"()[\]]/g, "");
      if (blanks.has(wordIdx) && cleanWord.length > 0) {
        // Noktalama işareti varsa kelimenin ardına ekle
        const trailingPunct = word.slice(cleanWord.length);
        return buildWordTilesMarkup(cleanWord, groupIndex, wordIdx) +
               (trailingPunct ? `<span class="word-static">${escapeHtml(trailingPunct)}</span>` : "");
      }
      return `<span class="word-static">${escapeHtml(word)}</span>`;
    })
    .join(" ");
}

function buildGroupMarkup(group) {
  return group.sentences
    .map(
      (s, i) =>
        `<div class="sentence-row" data-sentence-index="${i}">${buildSentenceMarkup(s, i)}</div>`
    )
    .join("");
}

// ─── Render ───────────────────────────────────────────────────────────────────
function updateLessonProgress() {
  const total = groups.length;
  const done = completedGroups.size;
  $("stepCount").textContent = `Parça ${current + 1} / ${total}`;
  $("progressPercent").textContent = `%${Math.round(done * 100 / total)}`;
  const track = $("lessonSteps");
  track.setAttribute("aria-valuemax", total);
  track.setAttribute("aria-valuenow", done);
  track.replaceChildren(...groups.map((_, index) => {
    const step = document.createElement("span");
    if (completedGroups.has(index)) step.className = "done";
    else if (index === current) step.className = "current";
    return step;
  }));
}

function render() {
  const group = groups[current];
  if (currentDataFile) {
    localStorage.setItem(`subscript_last_group_${currentDataFile}`, String(current));
  }
  const isCompleted = completedGroups.has(current);
  selectedHintWord = null;
  activeHintState = isCompleted ? null : hintStateForPart();
  isCurrentPartFirstTry = !isCompleted && !activeHintState?.used;

  updateLessonProgress();

  // Segment meta
  $("segmentNumber").textContent = `PARÇA ${String(current + 1).padStart(2, "0")}`;
  $("segmentTime").textContent = `${stamp(group.start)} — ${stamp(group.end)}`;

  if ($("prevPartButton")) {
    $("prevPartButton").disabled = current === 0;
  }
  if ($("nextPartButton")) {
    $("nextPartButton").disabled = current >= furthestGroup || current >= groups.length - 1;
  }
  $("checkButton").disabled = isCompleted;

  // Boşlukları render et
  $("fillSentence").innerHTML = buildGroupMarkup(group);
  renderSaveStudyTools();
  if (isCompleted) {
    document.querySelectorAll(".tile-char-input").forEach((input) => {
      input.value = input.dataset.expected;
      input.disabled = true;
    });
  } else {
    restorePartHints();
  }
  updateHintButtonLabel();
  $("feedback").className = "feedback";
  $("feedback").innerHTML = isCompleted
    ? `<span class="correct">Bu parça tamamlandı.</span> İstersen tekrar dinleyebilirsin.`
    : "";

  setupTileEvents();

  // Sidebar listesi
  renderSidebar();

  // İlk kutuya otomatik odaklan
  $("fillSentence").querySelector(".tile-char-input:not(:disabled):not([readonly])")?.focus();
}

async function saveStudyItem(itemType, content = "") {
  if (!authToken) {
    showAppNotice("Kaydetmek için giriş yapmalısın.", "error");
    return;
  }
  if (!currentDataFile) return;
  try {
    const result = await apiRequest("/api/saved-items", {
      method: "POST",
      body: JSON.stringify({ itemType, clipId: currentDataFile, groupIndex: current, content })
    });
    const names = { word: "Kelime", sentence: "Cümle", clip: "Klip" };
    showAppNotice(`${names[itemType]} kaydedildi.`, "success");
    if (sectionForPath(window.location.pathname) === "profile") loadSavedItems();
    return result.item;
  } catch (error) {
    showAppNotice(error.message || "Kayıt eklenemedi.", "error");
    return null;
  }
}

let savedClipState = null;
let savingClip = false;
async function renderSaveStudyTools() {
  const clipButton = $("saveClipBtn");
  if (!clipButton) return;
  clipButton.hidden = !authToken;
  if (!authToken || !currentDataFile) return;
  const clip = currentDataFile;
  const token = authToken;
  clipButton.disabled = true;
  try {
    const data = await apiRequest("/api/saved-items");
    if (clip !== currentDataFile || token !== authToken) return;
    const item = (data.items || []).find((entry) => entry.itemType === "clip" && entry.clipId === clip);
    savedClipState = { clip, token, id: item?.id ?? null };
    clipButton.textContent = savedClipState.id ? "Kaydedildi · Kaldır" : "Klibi kaydet";
    clipButton.setAttribute("aria-pressed", String(Boolean(savedClipState.id)));
    clipButton.disabled = savingClip;
  } catch {
    if (clip !== currentDataFile || token !== authToken) return;
    savedClipState = null;
    clipButton.textContent = "Kayıt durumu alınamadı";
    clipButton.removeAttribute("aria-pressed");
  }
}

function renderSidebar() {
  $("segmentList").innerHTML = groups
    .map((g, i) => {
      let icon = ICONS.locked;
      let text = "Kilitli";
      let statusClass = "";

      if (completedGroups.has(i)) {
        icon = ICONS.done;
        text = g.sentences.map((s) => s.text).join(" ");
        statusClass = " done";
        if (i === current) statusClass += " active";
      } else if (i === current) {
        icon = ICONS.active;
        text = "Şimdi çalışıyor";
        statusClass = " active";
      } else if (i <= furthestGroup) {
        icon = ICONS.active;
        text = "Devam et";
        statusClass = " unlocked";
      }

      return `<button class="segment-item${statusClass}" data-index="${i}">
        <div class="seg-status-icon">${icon}</div>
        <div class="seg-content">
          <span class="time">${stamp(g.start)}</span>
          <p>${text}</p>
        </div>
      </button>`;
    })
    .join("");

  document.querySelectorAll(".segment-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.index);
      if (i <= furthestGroup) {
        current = i;
        render();
        play(true);
      }
    });
  });
}

// ─── Harf Kutuları (Tiles) Etkileşim Yönetimi ──────────────────────────────────
function setupTileEvents() {
  const tiles = [...document.querySelectorAll(".tile-char-input")];

  tiles.forEach((tile, index) => {
    const wordGroup = tile.closest(".word-tiles-group");
    tile.addEventListener("pointerdown", () => { selectedHintWord = wordGroup; });
    // Harf yazıldığında otomatik sonrakine geç
    tile.addEventListener("input", () => {
      selectedHintWord = wordGroup;
      wordGroup.classList.remove("is-correct", "is-wrong");
      const val = tile.value.trim();
      if (!val) tile.value = "";
      tile.classList.remove("is-correct", "is-wrong");
      if (val.length > 0) {
        tile.value = val[val.length - 1].toLowerCase();
        // Bir sonraki kutuya geç
        const next = tiles.slice(index + 1).find((candidate) => !candidate.readOnly);
        if (next) {
          next.focus();
          next.select();
        } else {
          // Son kutuysa kontrol butonunu hedefle
          $("checkButton").focus();
        }
      }
    });

    // Backspace & Sol/Sağ ok tuşlarıyla rahat gezinme
    tile.addEventListener("keydown", (e) => {
      if (e.key === "Backspace") {
        selectedHintWord = wordGroup;
        if ((tile.readOnly || !tile.value) && index > 0) {
          const previous = tiles.slice(0, index).reverse().find((candidate) => !candidate.readOnly);
          if (previous) {
            e.preventDefault();
            previous.focus();
            previous.value = "";
            selectedHintWord = previous.closest(".word-tiles-group");
          }
        }
      } else if (e.key === "ArrowLeft" && index > 0) {
        e.preventDefault();
        tiles[index - 1].focus();
        selectedHintWord = tiles[index - 1].closest(".word-tiles-group");
      } else if (e.key === "ArrowRight" && index < tiles.length - 1) {
        e.preventDefault();
        tiles[index + 1].focus();
        selectedHintWord = tiles[index + 1].closest(".word-tiles-group");
      } else if (e.key === "Enter") {
        e.preventDefault();
        checkAnswer();
      }
    });

    tile.addEventListener("focus", () => { selectedHintWord = wordGroup; tile.select(); });
  });
}

// ─── Playback & Canlı Ses Dalgası ─────────────────────────────────────────────
function updatePlayUI(isPlaying) {
  const btn = $("listenButton");
  const txt = $("listenButtonText");
  const iconWrap = $("playIconWrap");
  if (!btn) return;

  if (isPlaying) {
    btn.classList.add("is-playing");
    txt.textContent = "Durdur";
    iconWrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
  } else {
    btn.classList.remove("is-playing");
    txt.textContent = "Oynat";
    iconWrap.innerHTML = `<svg class="play-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  }
  iconWrap.classList.remove("icon-crossfade");
  void iconWrap.offsetWidth;
  iconWrap.classList.add("icon-crossfade");
}

function disableSubtitles() {
  if (!player || !playerReady) return;
  try {
    // Altyazı parçasını kapat
    if (typeof player.unloadModule === "function") {
      player.unloadModule("captions");
      player.unloadModule("cc");
    }
    if (typeof player.setOption === "function") {
      player.setOption("captions", "track", {});
      player.setOption("cc", "track", {});
    }
  } catch (e) {}
}

function stopLoopMonitor() {
  if (loopInterval) {
    clearInterval(loopInterval);
    loopInterval = null;
  }
}

function startLoopMonitor() {
  stopLoopMonitor();
  disableSubtitles();
  const group = groups[current];
  loopInterval = setInterval(() => {
    if (!playerReady) return;
    try {
      const now = player.getCurrentTime();
      if (now >= group.end) {
        player.pauseVideo();
        stopLoopMonitor();
        updatePlayUI(false);
      }
    } catch (e) {}
  }, 100);
}

function play(fromStart = false) {
  if (sectionForPath(window.location.pathname) !== "learn") return;
  if (!playerReady) return;
  const group = groups[current];

  if (fromStart) {
    player.seekTo(group.start, true);
  } else {
    const now = player.getCurrentTime();
    if (now < group.start || now >= group.end - 0.1) {
      player.seekTo(group.start, true);
    }
  }

  player.setPlaybackRate(speed);
  player.playVideo();
  $("listenButtonText").textContent = "Yükleniyor…";
}

function togglePlayPause() {
  if (sectionForPath(window.location.pathname) !== "learn") return;
  if (!playerReady) return;
  const state = player.getPlayerState();
  if (state === 1) { // PLAYING
    player.pauseVideo();
    stopLoopMonitor();
    updatePlayUI(false);
  } else {
    play(false);
  }
}

// ─── Parça başına tek kelimeyi hedefleyen üç ipucu ───────────────────────────
function hintStateForPart() {
  let parts = clipHintStates.get(currentDataFile);
  if (!parts) {
    parts = new Map();
    clipHintStates.set(currentDataFile, parts);
  }
  const partId = groups[current]?.sourceGroupIndex ?? current;
  if (!parts.has(partId)) parts.set(partId, { used: 0, letters: new Map(), meaning: null });
  return parts.get(partId);
}

const hintWordKey = (word) => `${word.dataset.group}:${word.dataset.wordIdx}`;
const hintWords = () => [...$("fillSentence").querySelectorAll(".word-tiles-group")];
function revealableLetters(word) {
  return [...word.querySelectorAll(".tile-char-input")].flatMap((tile, index) =>
    tile.readOnly || tile.value.toLowerCase() === tile.dataset.expected ? [] : [index]
  );
}

function showLetterHints(word, indices) {
  if (!indices?.size) return;
  const tiles = word.querySelectorAll(".tile-char-input");
  for (const index of indices) {
    const tile = tiles[index];
    tile.value = tile.dataset.expected;
    tile.readOnly = true;
    tile.classList.remove("is-wrong");
    tile.classList.add("is-hinted");
  }
}

function showPartMeaning() {
  const meaning = activeHintState?.meaning;
  if (!meaning) return;
  const word = hintWords().find((element) => hintWordKey(element) === meaning.key);
  const bubble = word?.querySelector(".hint-meaning-bubble");
  if (bubble) {
    bubble.textContent = meaning.text;
    bubble.style.display = "block";
  }
}

function restorePartHints() {
  hintWords().forEach((word) => showLetterHints(word, activeHintState.letters.get(hintWordKey(word))));
  showPartMeaning();
}

function updateHintButtonLabel() {
  const remaining = HINT_LIMIT - (activeHintState?.used ?? HINT_LIMIT);
  $("hintCount").textContent = remaining ? `${remaining} İPUCU HAKKI` : "İPUCU TÜKENDİ";
  $("hintButton").disabled = remaining === 0 || !!activeHintState?.meaning?.pending || completedGroups.has(current);
}

function giveHint() {
  if (clipLoading || pendingClipReset?.clipId === currentDataFile) return false;
  const state = activeHintState;
  if (!state || state.used >= HINT_LIMIT || state.meaning?.pending || completedGroups.has(current)) return false;

  const wantsMeaning = state.used === HINT_LIMIT - 1;
  const availableWords = hintWords();
  const manualTarget = availableWords.includes(selectedHintWord) ? selectedHintWord : null;
  const fallbackTarget = availableWords.find((word) => revealableLetters(word).length) ?? (wantsMeaning ? availableWords[0] : null);
  const target = manualTarget && (wantsMeaning || revealableLetters(manualTarget).length)
    ? manualTarget : fallbackTarget;
  if (!target) return false;

  const key = hintWordKey(target);
  const feedback = $("feedback");
  feedback.className = "feedback partial";
  if (wantsMeaning) {
    state.meaning = { key, text: "…", pending: true };
    showPartMeaning();
    feedback.textContent = "İpucu: Türkçe anlam aranıyor…";
    fetchMeaning(target.dataset.reviewWord || target.dataset.word).then((meaning) => {
      const foundMeaning = meaning && meaning !== "bağlamdan çıkarınız";
      if (foundMeaning) {
        state.used++;
        state.meaning = { key, text: meaning };
      } else {
        state.meaning = null;
      }

      if (activeHintState === state && !completedGroups.has(current)) {
        if (foundMeaning) {
          isCurrentPartFirstTry = false;
          showPartMeaning();
        } else {
          const word = hintWords().find((element) => hintWordKey(element) === key);
          const bubble = word?.querySelector(".hint-meaning-bubble");
          if (bubble) bubble.style.display = "none";
        }
        if (feedback.textContent === "İpucu: Türkçe anlam aranıyor…") {
          feedback.textContent = foundMeaning
            ? `İpucu: Seçilen kelimenin Türkçesi: ${meaning}.`
            : "Türkçe anlam bulunamadı. İpucu hakkın duruyor.";
        }
        updateHintButtonLabel();
      }
    });
  } else {
    isCurrentPartFirstTry = false;
    state.used++;
    const candidates = revealableLetters(target);
    const index = candidates[Math.floor(Math.random() * candidates.length)];
    if (!state.letters.has(key)) state.letters.set(key, new Set());
    const indices = state.letters.get(key);
    indices.add(index);
    showLetterHints(target, indices);
    feedback.textContent = "İpucu: Bir harf gösterildi.";
  }
  updateHintButtonLabel();
  return true;
}

// ─── Cevap Kontrolü & Oyunlaştırma ────────────────────────────────────────────
function checkAnswer() {
  if (clipLoading || pendingClipReset?.clipId === currentDataFile || completedGroups.has(current)) return;
  const wordGroups = [...document.querySelectorAll(".word-tiles-group")];
  const feedback = $("feedback");

  let allFilled = true;
  let allCorrect = true;
  const incompleteWords = [];
  const wrongWords = [];

  if (wordGroups.some((group) => [...group.querySelectorAll(".tile-char-input")].some((input) => !input.value.trim()))) {
    feedback.className = "feedback partial";
    feedback.textContent = "Önce boşlukları doldur.";
    return;
  }

  wordGroups.forEach((groupEl) => {
    const tiles = [...groupEl.querySelectorAll(".tile-char-input")];
    const userWord = normalize(tiles.map((t) => t.value).join(""));
    const targetWord = normalize(tiles.map((t) => t.dataset.expected).join(""));

    if (userWord.length < targetWord.length) {
      allFilled = false;
      incompleteWords.push(groupEl.dataset.word);
    }

    const isMatch = userWord === targetWord;
    groupEl.classList.remove("is-correct", "is-wrong");
    tiles.forEach((tile) => {
      tile.classList.remove("is-correct", "is-wrong");
      const actual = normalize(tile.value);
      const expected = normalize(tile.dataset.expected);
      tile.classList.add(actual && actual === expected ? "is-correct" : "is-wrong");
    });
    void groupEl.offsetWidth; // Reflow tetikle

    if (isMatch) {
      groupEl.classList.add("is-correct");
    } else {
      groupEl.classList.add("is-wrong");
      allCorrect = false;
      wrongWords.push(groupEl.dataset.word);
    }
  });

  if (!allFilled) {
    feedback.className = "feedback partial";
    feedback.textContent = "Önce boşlukları doldur.";
    return;
  }

  if (allCorrect) {
    completedGroups.add(current);
    updateLessonProgress();
    updateHintButtonLabel();
    furthestGroup = Math.min(groups.length - 1, Math.max(furthestGroup, current + 1));

    // Streak (Seri) Güncelleme
    currentStreak++;
    if (currentStreak > maxStreak) maxStreak = currentStreak;
    if (isCurrentPartFirstTry) firstTrySuccessCount++;

    updateStreakUI();

    feedback.className = "feedback success";
    feedback.innerHTML = `<span class="correct">Eksiksiz ve doğru!</span> Harika dinleme.`;
    feedback.classList.remove("is-confirmed");
    void feedback.offsetWidth;
    feedback.classList.add("is-confirmed");

    const completedIndex = current;
    const completedClipId = currentDataFile;
    const completedRevision = progressRevision;
    const completedLoad = clipLoadSequence;
    // İlerlemeyi sunucuya kaydet
    if (authToken) {
      apiRequest('/api/progress', {
        method: 'POST',
        body: JSON.stringify({
          clipId: completedClipId,
          groupIndex: completedIndex,
          progressRevision: completedRevision,
          completed: true,
          firstTry: isCurrentPartFirstTry,
          attempts: (activeHintState?.used ?? 0) + 1
        })
      }).catch(() => {
        if (currentDataFile === completedClipId && progressRevision === completedRevision
            && pendingClipReset?.clipId !== completedClipId) {
          showAppNotice("İlerlemen kaydedilemedi. Klip sıfırlandıysa yeniden açıp tekrar dene.", "error");
        }
      });
      apiRequest('/api/review-items/complete', {
        method: 'POST',
        body: JSON.stringify({ clipId: currentDataFile, groupIndex: current })
      }).then(() => {
        loadReviewQueue();

      }).catch(() => {});
    }

    setTimeout(() => {
      if (current !== completedIndex || clipLoadSequence !== completedLoad || progressRevision !== completedRevision
          || pendingClipReset?.clipId === completedClipId) return;
      if (current < groups.length - 1) {
        current++;
        render();
        play(true);
      } else {
        // Klip Tamamlandı - Final Modalı & Konfeti
        showCompletionModal();
      }
    }, 1100);
  } else {
    // Hatalı cevapta streak sıfırlanır
    currentStreak = 0;
    isCurrentPartFirstTry = false;
    updateStreakUI();
    feedback.className = "feedback partial";
    feedback.textContent = "Bazı cevaplar yanlış. İşaretli alanları tekrar dene.";
    if (authToken && currentDataFile && wrongWords.length) {
      apiRequest('/api/review-items', {
        method: 'POST',
        body: JSON.stringify({ clipId: currentDataFile, groupIndex: current, words: wrongWords })
      }).catch(() => {});
    }
  }
}

function updateStreakUI() {
  const badge = $("streakBadge");
  const count = $("streakCount");
  if (!badge || !count) return;
  if (!badge || !count) return;

  count.textContent = currentStreak;
  if (currentStreak >= 2) {
    badge.classList.add("active");
  } else {
    badge.classList.remove("active");
  }
}

// ─── Final Tebrik Modalı ve Konfeti Efekti ────────────────────────────────────
function showCompletionModal() {
  const modal = $("completionModal");
  if (!modal) return;

  const total = groups.length;
  const accuracy = Math.round((firstTrySuccessCount / total) * 100);

  $("statAccuracy").textContent = `%${accuracy}`;
  $("statMaxStreak").textContent = `${maxStreak}`;
  $("statTotalParts").textContent = `${total}`;

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  modal.querySelector('[role="dialog"]')?.focus({ preventScroll: true });
  loadNextRecommendation();
  launchConfetti();
}

function closeCompletionModal() {
  const modal = $("completionModal");
  modal?.classList.remove("open");
  modal?.setAttribute("aria-hidden", "true");
}

async function loadNextRecommendation() {
  const container = $("nextRecommendation");
  if (!container || !authToken) return;
  container.hidden = true;
  try {
    const { recommendation, reason } = await apiRequest(`/api/recommendations/next?exclude=${encodeURIComponent(currentDataFile)}`);
    if (!recommendation) return;
    $("nextRecommendationReason").textContent = String(reason || "Sıradaki klip").toUpperCase();
    $("nextRecommendationTitle").textContent = recommendation.title;
    $("nextRecommendationMeta").textContent = `${recommendation.level || "B1"} · ${recommendation.groupCount || recommendation.sentenceCount || "Kısa"} parça`;
    $("nextRecommendationBtn").dataset.clipId = recommendation.id;
    container.hidden = false;
  } catch {
    container.hidden = true;
  }
}

async function shareCompletion() {
  const title = String($("clipTitle")?.textContent || "bir klip").trim();
  const accuracy = String($("statAccuracy")?.textContent || "%0");
  const text = `subscript.'te ${title} klibini ${accuracy} doğrulukla tamamladım. Film ve dizilerle İngilizce çalışıyorum.`;
  try {
    if (navigator.share) await navigator.share({ title: "subscript. ilerlemem", text });
    else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showAppNotice("İlerleme metni panoya kopyalandı.");
    } else showAppNotice("Paylaşım bu tarayıcıda kullanılamıyor.");
  } catch (error) {
    if (error?.name !== "AbortError") showAppNotice("Paylaşım hazırlanamadı. Lütfen tekrar dene.");
  }
}

function launchConfetti() {
  const canvas = $("confettiCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const pieces = [];
  const colors = ["#ff6838", "#10b981", "#3b82f6", "#f59e0b", "#ec4899", "#ffffff"];

  for (let i = 0; i < 90; i++) {
    pieces.push({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height * 0.5,
      w: Math.random() * 8 + 6,
      h: Math.random() * 8 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      vy: Math.random() * 3 + 2.5,
      vx: (Math.random() - 0.5) * 2,
      rot: Math.random() * 360,
      vrot: (Math.random() - 0.5) * 6
    });
  }

  let animationFrame;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let active = false;

    pieces.forEach((p) => {
      p.y += p.vy;
      p.x += p.vx;
      p.rot += p.vrot;

      if (p.y < canvas.height) active = true;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });

    if (active) {
      animationFrame = requestAnimationFrame(draw);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      cancelAnimationFrame(animationFrame);
    }
  }
  draw();
}

// ─── Klavye Kısayolları (Keyboard Shortcuts) ──────────────────────────────────
function setupKeyboardShortcuts() {
  window.addEventListener("keydown", (e) => {
    // Sadece öğrenme sayfasındayken kısayollar geçerlidir
    if (sectionForPath(window.location.pathname) !== "learn" || $("libraryModal")?.open) return;
    const targetTag = e.target.tagName.toLowerCase();
    if (targetTag === "input" || targetTag === "textarea" || targetTag === "button" || targetTag === "a") return;

    // Space: Oynat / Duraklat
    if (e.code === "Space") {
      e.preventDefault();
      togglePlayPause();
    }
    // R tuşu: Mevcut parçayı başa sar
    else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      play(true);
    }
  });
}

// ─── Controls Event Listeners ─────────────────────────────────────────────────
$("listenButton").addEventListener("click", togglePlayPause);
$("videoOverlay").addEventListener("click", togglePlayPause);
$("checkButton").addEventListener("click", checkAnswer);
$("hintButton").addEventListener("click", giveHint);

$("prevPartButton").addEventListener("click", () => {
  if (current > 0) {
    current--;
    render();
    play(true);
  }
});

$("nextPartButton").addEventListener("click", () => {
  if (current < furthestGroup && current < groups.length - 1) {
    current++;
    render();
    play(true);
  }
});

$("backButton").addEventListener("click", () => {
  if (playerReady) play(true);
});

$("speedButton").addEventListener("click", () => {
  speed = speed === 1 ? 0.75 : speed === 0.75 ? 0.5 : 1;
  $("speedButton").textContent = `${speed}×`;
  if (playerReady) player.setPlaybackRate(speed);
});

function updateResetClipButton() {
  const disabled = clipLoading || Boolean(pendingClipReset) || !currentDataFile || !groups.length;
  for (const id of ["resetClipProgressBtn", "restartModalBtn"]) {
    const button = $(id);
    if (button) button.disabled = disabled;
  }
}

async function resetActiveClipProgress() {
  if (!authToken || clipLoading || pendingClipReset || !currentDataFile || !groups.length) return;

  const clipId = currentDataFile;
  const title = $("clipTitle").textContent;
  if (!window.confirm(`“${title}” klibindeki ilerleme silinecek. Diğer kliplerin ve kaydettiklerin değişmeyecek. Baştan başlamak istiyor musun?`)) return;

  const request = apiRequest(`/api/progress/${encodeURIComponent(clipId)}`, { method: "DELETE" });
  pendingClipReset = { clipId, request };
  updateResetClipButton();

  try {
    const result = await request;
    localStorage.removeItem(`subscript_last_group_${clipId}`);
    clipHintStates.delete(clipId);
    if (!clipLoading && currentDataFile === clipId) {
      progressRevision = result.progressRevision;
      completedGroups = new Set();
      current = 0;
      furthestGroup = 0;
      currentStreak = 0;
      maxStreak = 0;
      firstTrySuccessCount = 0;
      closeCompletionModal();
      updateStreakUI();
      render();
      play(true);
    }
    showAppNotice(`“${title}” klibinin ilerlemesi sıfırlandı.`, "success");
  } catch (error) {
    if (!clipLoading && currentDataFile === clipId && completedGroups.has(current)) render();
    showAppNotice(error.message || "İlerleme sıfırlanamadı. Tekrar dene.", "error");
  } finally {
    pendingClipReset = null;
    updateResetClipButton();
  }
}

$("resetClipProgressBtn")?.addEventListener("click", resetActiveClipProgress);

$("restartModalBtn")?.addEventListener("click", resetActiveClipProgress);
if ($("shareProgressBtn")) $("shareProgressBtn").addEventListener("click", shareCompletion);
if ($("nextRecommendationBtn")) $("nextRecommendationBtn").addEventListener("click", async () => {
  const clipId = $("nextRecommendationBtn").dataset.clipId;
  if (!clipId) return;
  closeCompletionModal();
  await switchClip(clipId);
});

// ─── Klip Kütüphanesi (Library Modal) ─────────────────────────────────────────
let globalCatalog = [];
let currentDataFile = "";
let libraryQuery = "";
let libraryLevel = "all";
let libraryTopic = "all";
let libraryAccent = "all";
let libraryDuration = "all";
let libraryDifficulty = "all";
let libraryPage = 1;
const LIBRARY_PAGE_SIZE = 4;

let authToken = "";
let authUser = null;
let loginMode = "login";
const authBackdrop = $("authBackdrop");
const loginBackdrop = $("loginBackdrop");

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.classList.toggle("dark-theme", isDark);
  const themeToggle = $("themeToggle");
  if (themeToggle) {
    themeToggle.checked = isDark;
    themeToggle.setAttribute("aria-label", isDark ? "Açık temaya geç" : "Koyu temaya geç");
  }
}

let noticeTimer = null;
function showAppNotice(message, type = "info", action) {
  const notice = $("appNotice");
  if (!notice) return;
  const isError = type === "error";
  const isSuccess = type === "success";
  const icon = isError
    ? `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m0 3.75h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/></svg>`
    : `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5"/></svg>`;
  const toast = document.createElement("div");
  toast.className = `app-toast app-toast-${isError ? "error" : isSuccess ? "success" : "info"}`;
  toast.setAttribute("role", isError ? "alert" : "status");
  toast.innerHTML = `<span class="app-toast-icon">${icon}</span><div class="app-toast-copy"><p>${isError ? "İşlem tamamlanamadı" : isSuccess ? "Tamamlandı" : "Bilgi"}</p><small></small><div class="app-toast-actions"></div></div><button type="button" class="app-toast-dismiss" aria-label="Bildirimi kapat"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12"/></svg></button>`;
  toast.querySelector("small").textContent = message;
  const dismiss = () => {
    toast.classList.add("is-hiding");
    window.setTimeout(() => { if (notice.contains(toast)) notice.hidden = true; }, 180);
  };
  toast.querySelector(".app-toast-dismiss").addEventListener("click", dismiss);
  if (action?.label && typeof action.onClick === "function") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => { dismiss(); action.onClick(); });
    toast.querySelector(".app-toast-actions").append(button);
  }
  notice.replaceChildren(toast);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (notice.contains(toast)) dismiss();
  }, 5000);
}

async function apiRequest(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      ...options,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) }
    });
  } catch (error) {
    showAppNotice("Sunucuya bağlanılamadı. İnternet bağlantını kontrol edip tekrar dene.", "error");
    throw error;
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "İstek başarısız.");
  return body;
}

function showLevelPicker() {
  $("levelBackdrop").classList.add("open");
}

async function saveLevel(level) {
  try {
    localStorage.setItem("subscript_level", level);
    if ($("levelBackdrop")) $("levelBackdrop").classList.remove("open");
    if (!authToken) {
      updateProfileUI();
      return;
    }
    const result = await apiRequest("/api/profile/level", { method: "POST", body: JSON.stringify({ level }) });
    if (result?.user) {
      authUser = result.user;
    }
    updateProfileUI();
  } catch (error) {
    if ($("authError")) $("authError").textContent = error.message;
  }
}

async function loadCatalog() {
  const level = authUser?.level || localStorage.getItem("subscript_level");
  const result = await apiRequest(level ? `${CLIPS_CATALOG}?level=${encodeURIComponent(level)}` : CLIPS_CATALOG);
  globalCatalog = result.clips;
}

async function ensureAuthenticated() {
  try {
    authUser = (await apiRequest("/api/me")).user;
    authToken = "cookie";
    return true;
  } catch {
    authToken = "";
    window.location.replace("/");
    return false;
  }
}

function setupAuth() {
  const showcaseClips = [
    { title: "Breaking Bad", youtubeId: "MPYlxeG-8_w" },
    { title: "Sons of Anarchy", youtubeId: "661f6PkKOL0" },
    { title: "The Office", youtubeId: "gO8N3L_aERg" },
    { title: "Game of Thrones", youtubeId: "oUjaljMMy2M" },
    { title: "The Godfather", youtubeId: "4m8f8dLa_ig" }
  ];
  const showcaseLayers = [
    document.querySelector(".showcase-layer-a"),
    document.querySelector(".showcase-layer-b")
  ];
  let showcaseIndex = 0;
  let activeShowcaseLayer = 0;
  const showNextShowcaseClip = () => {
    if (!showcaseLayers[0] || !showcaseLayers[1]) return;
    const clip = showcaseClips[showcaseIndex % showcaseClips.length];
    const nextLayer = showcaseLayers[activeShowcaseLayer === 0 ? 1 : 0];
    nextLayer.style.backgroundImage = `url("https://img.youtube.com/vi/${clip.youtubeId}/maxresdefault.jpg")`;
    nextLayer.classList.add("is-visible");
    showcaseLayers[activeShowcaseLayer].classList.remove("is-visible");
    activeShowcaseLayer = activeShowcaseLayer === 0 ? 1 : 0;
    showcaseIndex += 1;
  };
  if (showcaseLayers[0] && showcaseLayers[1]) {
    showcaseLayers[0].style.backgroundImage = `url("https://img.youtube.com/vi/${showcaseClips[0].youtubeId}/maxresdefault.jpg")`;
    showcaseLayers[0].classList.add("is-visible");
    window.setInterval(showNextShowcaseClip, 2000);
  }

  const showStep = (step) => {
    ["welcomeStep", "profileStep"].forEach((id) => {
      const element = $(id);
      if (element) element.hidden = true;
    });
    const target = $(step);
    if (target) target.hidden = false;
  };
  if (localStorage.getItem("subscript_onboarding_seen") === "1" || authToken) {
    authBackdrop.classList.remove("open");
  }
  showStep("welcomeStep");
  $("welcomeContinue").addEventListener("click", () => showStep("profileStep"));
  $("onboardingLogin").addEventListener("click", openLoginModal);
  $("profileBack").addEventListener("click", () => showStep("welcomeStep"));
  $("profileContinue").addEventListener("click", () => {
    const name = $("authName").value.trim();
    if (!name) {
      $("authError").textContent = "Adını yazman yeterli.";
      return;
    }
    localStorage.setItem("subscript_name", name);
    localStorage.setItem("subscript_onboarding_seen", "1");
    $("authBackdrop").classList.remove("open");
    showLevelPicker();
  });
  $("skipOnboarding").addEventListener("click", () => {
    localStorage.setItem("subscript_onboarding_seen", "1");
    $("authBackdrop").classList.remove("open");
  });
  document.querySelectorAll("[data-level]").forEach((button) => button.addEventListener("click", () => saveLevel(button.dataset.level)));
  $("startTestButton").addEventListener("click", () => {
    $("startTestButton").hidden = true;
    $("levelOptions").hidden = true;
    $("levelTest").hidden = false;
    runLevelTest();
  });
  $("skipLevelButton").addEventListener("click", () => $("levelBackdrop").classList.remove("open"));
}

function setLoginError(id, message) {
  const element = $(id);
  if (element) element.textContent = message;
}

function setLoginBusy(busy) {
  const button = $("loginSubmitButton");
  const label = $("loginSubmitLabel");
  if (!button || !label) return;
  button.disabled = busy;
  label.textContent = busy ? "Giriş yapılıyor…" : "Giriş yap";
  $("loginForm").querySelectorAll("input, button").forEach((element) => {
    if (element.id !== "closeLoginButton" && element.id !== "loginRegisterHint") element.disabled = busy;
  });
}

function closeLoginModal() {
  if (!loginBackdrop) return;
  loginBackdrop.classList.remove("open");
  loginBackdrop.setAttribute("aria-hidden", "true");
}

function openLoginModal() {
  window.location.assign("/");
}

function setLoginMode(mode) {
  loginMode = mode;
  const isRegister = mode === "register";
  document.querySelectorAll(".login-name-field").forEach((element) => {
    element.hidden = false;
  });
  document.querySelectorAll(".login-email-field").forEach((element) => {
    element.hidden = !isRegister;
  });
  $("loginTitle").textContent = isRegister ? "Kendi hesabını oluştur." : "Kaldığın yerden devam et.";
  document.querySelector(".login-form-subtitle").textContent = isRegister
    ? "İlerlemeni kaydetmek için bir dakikadan kısa sürede hesabını oluştur."
    : "İlerlemeni ve favori kliplerini kaydetmek için giriş yap.";
  $("loginSubmitLabel").textContent = isRegister ? "Hesap oluştur" : "Giriş yap";
  $("loginAccountPrompt").textContent = isRegister ? "Zaten hesabın var mı?" : "Henüz hesabın yok mu?";
  $("loginRegisterHint").textContent = isRegister ? "Giriş yap" : "Ücretsiz başla";
}

function openRegisterModal() {
  window.location.assign("/?register=1");
}

async function submitLogin(event) {
  event.preventDefault();
  if (authToken) {
    closeLoginModal();
    return;
  }

  const username = $("loginName").value.trim();
  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;
  const name = username;
  setLoginError("loginNameError", !username ? "Kullanıcı adını yaz." : "");
  setLoginError("loginEmailError", loginMode === "register" && (!email ? "E-posta adresini yaz." : !email.includes("@") ? "Geçerli bir e-posta adresi yaz." : ""));
  setLoginError("loginPasswordError", !password ? "Şifreni yaz." : password.length < 8 ? "Şifren en az 8 karakter olmalı." : "");
  setLoginError("loginSubmitError", "");
  if (!username || !password || password.length < 8 || (loginMode === "register" && (!name || !email || !email.includes("@")))) return;

  setLoginBusy(true);
  try {
    const result = await apiRequest(loginMode === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST",
      body: JSON.stringify(loginMode === "register"
        ? { name, email, password, remember: $("loginRemember").checked }
        : { name, password, remember: $("loginRemember").checked })
    });
    authToken = "cookie";
    authUser = result.user;
    if (authUser.name) localStorage.setItem("subscript_name", authUser.name);
    closeLoginModal();
    updateProfileUI();
    await loadCatalog();
  } catch (error) {
    setLoginError("loginSubmitError", error.message || "Giriş yapılamadı. Lütfen tekrar dene.");
  } finally {
    setLoginBusy(false);
  }
}

async function loadUserStats() {
  if (!authToken) return;
  try {
    const stats = await apiRequest('/api/stats');
    if ($('profileMinutes')) $('profileMinutes').textContent = Math.round(stats.totalMinutes || 0);
    if ($('profileAccuracy')) $('profileAccuracy').textContent = stats.accuracy ? `%${Math.round(stats.accuracy)}` : '—';
    if ($('profileStreak')) $('profileStreak').textContent = stats.currentStreak || 0;
    if ($('profilePoints')) $('profilePoints').textContent = stats.totalPoints || 0;
    if ($('profileCompletedCount')) $('profileCompletedCount').textContent = stats.totalCompleted || 0;
    const weeklyGoal = Number(stats.weeklyGoal) || 3;
    const weeklyActiveDays = Math.min(Number(stats.weeklyActiveDays) || 0, weeklyGoal);
    const weeklyPercent = Math.min(100, Math.round((weeklyActiveDays / weeklyGoal) * 100));
    if ($("weeklyGoalCount")) $("weeklyGoalCount").textContent = `${weeklyActiveDays} / ${weeklyGoal} gün`;
    if ($("weeklyGoalFill")) $("weeklyGoalFill").style.width = `${weeklyPercent}%`;
    if ($("weeklyGoalCopy")) $("weeklyGoalCopy").textContent = weeklyActiveDays >= weeklyGoal ? "Bu haftaki hedefini tamamladın. İstersen ritmini koruyabilirsin." : `Bu hafta ${weeklyGoal - weeklyActiveDays} gün daha kısa bir pratik yap.`;
    if ($("weeklyGoalNote")) $("weeklyGoalNote").textContent = weeklyActiveDays >= weeklyGoal ? "Hedef tamamlandı — ekstra çalışma tamamen senin seçimin." : "Hedef, baskı yaratmadan düzen kurmana yardımcı olur.";
    const completed = Number(stats.totalCompleted) || 0;
    const streak = Number(stats.currentStreak) || 0;
    const updateAchievement = (cardId, statusId, reached, progress) => {
      const card = $(cardId);
      const status = $(statusId);
      if (card) card.classList.toggle("is-earned", reached);
      if (status) status.textContent = reached ? "Kazanıldı" : progress;
    };
    updateAchievement("achievementFirst", "achievementFirstStatus", completed >= 1, "Başla");
    updateAchievement("achievementHunter", "achievementHunterStatus", completed >= 10, `${Math.min(completed, 10)} / 10`);
    updateAchievement("achievementRegular", "achievementRegularStatus", streak >= 3, `${Math.min(streak, 3)} / 3`);
    if ($("profileResumeTitle") && stats.lastProgress) {
      $("profileResumeTitle").textContent = stats.lastProgress.clipTitle;
      $("profileResumeMeta").textContent =
        `Parça ${Number(stats.lastProgress.groupIndex) + 1} tamamlandı. Devam etmek için klibe dön.`;
      if (!localStorage.getItem("subscript_last_clip")) {
        localStorage.setItem("subscript_last_clip", stats.lastProgress.clipId);
      }
    }
    if ($("profileResumeTitle") && !stats.lastProgress) {
      $("profileResumeTitle").textContent = "Henüz başlamadın";
      $("profileResumeMeta").textContent = "Bir klip seçerek ilk pratiğine başlayabilirsin.";
    }
    loadReviewQueue();
  } catch {
    showAppNotice("İstatistikler yüklenemedi. Lütfen tekrar dene.");
  }
}

async function loadReviewQueue() {
  const card = $("reviewQueueCard");
  const list = $("reviewQueueList");
  if (!authToken || !card || !list) return;
  try {
    const { items } = await apiRequest("/api/review-items");
    const reviewItems = Array.isArray(items) ? items : [];
    card.hidden = reviewItems.length === 0;
    if (!reviewItems.length) return;
    $("reviewQueueCount").textContent = `${reviewItems.length} ÖĞE`;
    list.innerHTML = reviewItems.slice(0, 3).map((item) => `
      <button type="button" class="review-queue-item" data-clip-id="${escapeHtml(item.clip_id)}" data-group-index="${Number(item.group_index)}">
        <span><strong>${escapeHtml(item.word)}</strong><small>${escapeHtml(item.clipTitle)} · Parça ${Number(item.group_index) + 1}</small></span>
        <span aria-hidden="true">→</span>
      </button>
    `).join("");
    list.querySelectorAll(".review-queue-item").forEach((button) => button.addEventListener("click", async () => {
      const clipId = button.dataset.clipId;
      const groupIndex = Number(button.dataset.groupIndex);
      if (!clipId || !Number.isInteger(groupIndex)) return;
      localStorage.setItem(`subscript_last_group_${clipId}`, String(groupIndex));
      showSection("learn");
      await switchClip(clipId);
    }));
  } catch {
    card.hidden = true;
  }
}

async function loadSavedItems() {
  const card = $("savedItemsCard");
  const list = $("savedItemsList");
  if (!card || !list) return;
  if (!authToken) {
    card.hidden = true;
    return;
  }
  try {
    const { items } = await apiRequest("/api/saved-items");
    const savedItems = Array.isArray(items) ? items : [];
    card.hidden = savedItems.length === 0;
    if (!savedItems.length) return;
    $("savedItemsCount").textContent = `${savedItems.length} ÖĞE`;
    const labels = { word: "KELİME", sentence: "CÜMLE", clip: "KLİP" };
    list.innerHTML = savedItems.map((item) => `
      <article class="saved-item" data-saved-id="${escapeHtml(item.id)}">
        <div class="saved-item-topline"><span class="saved-item-type">${labels[item.itemType] || "KAYIT"}</span><span>${escapeHtml(item.clipTitle)}</span></div>
        <strong>${escapeHtml(item.content)}</strong>
        ${item.exampleText && item.itemType === "word" ? `<p class="saved-item-example">${escapeHtml(item.exampleText)}</p>` : ""}
        ${item.reviewStatus ? `<span class="saved-item-review">↻ ${escapeHtml(item.reviewStatus)}</span>` : ""}
        <div class="saved-item-note-row">
          <input type="text" maxlength="280" value="${escapeHtml(item.note)}" placeholder="Kısa bir not ekle" aria-label="${escapeHtml(item.content)} için not" />
          <button type="button" data-save-note>Notu kaydet</button>
          <button type="button" data-remove-saved aria-label="Kaydı sil">×</button>
        </div>
      </article>
    `).join("");
    list.querySelectorAll(".saved-item").forEach((entry) => {
      const id = entry.dataset.savedId;
      entry.querySelector("[data-save-note]")?.addEventListener("click", async () => {
        const note = entry.querySelector("input")?.value || "";
        try {
          await apiRequest(`/api/saved-items/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ note }) });
          showAppNotice("Not kaydedildi.", "success");
        } catch (error) {
          showAppNotice(error.message || "Not kaydedilemedi.", "error");
        }
      });
      entry.querySelector("[data-remove-saved]")?.addEventListener("click", async () => {
        try {
          await apiRequest(`/api/saved-items/${encodeURIComponent(id)}`, { method: "DELETE" });
          await loadSavedItems();
        } catch (error) {
          showAppNotice(error.message || "Kayıt silinemedi.", "error");
        }
      });
    });
  } catch {
    card.hidden = true;
  }
}

function updateProfileUI() {
  const isAuthenticated = Boolean(authToken && authUser);
  const name = isAuthenticated ? authUser.name : "Misafir";
  const level = isAuthenticated ? authUser.level : "";
  const dailyMinutes = isAuthenticated ? Number(authUser.dailyMinutes || 10) : 10;
  const dailyGoal = isAuthenticated ? authUser.learningGoal : "listening";
  const dailyPlanCopy = {
    listening: ["Dinleme kulağını geliştir.", "Kısa bir sahneyi dinle, zorlandığın cümleleri tekrar et."],
    speaking: ["Duyduğunu sesli tekrar et.", "Bir sahne seç, cümleleri durdurup kendi sesinle yeniden söyle."],
    work: ["İş İngilizcesi için kısa pratik yap.", "Bugün bir sahnedeki doğal ifadeyi seçip notlarına ekle."],
    travel: ["Seyahat İngilizcesine bir adım yaklaş.", "Bugün günlük bir diyaloğu dinle ve en az bir kalıbı tekrar et."]
  };
  const [dailyPlanTitle, dailyPlanDescription] = dailyPlanCopy[dailyGoal] || dailyPlanCopy.listening;
  const language = localStorage.getItem("subscript_language") || "en";
  const flags = { en: "🇬🇧", de: "🇩🇪", fr: "🇫🇷", es: "🇪🇸" };
  const initial = getInitials(name);
  document.querySelectorAll(".avatar").forEach((avatar) => {
    avatar.hidden = !isAuthenticated;
  });
  if (isAuthenticated) applyAvatarStyle(initial);
  $("headerProfileName").textContent = isAuthenticated ? name : "Giriş yap";
  $("menuProfileName").textContent = name;
  $("menuProfileLevel").textContent = level ? `İngilizce · ${level}` : "Giriş yaparak profilini görüntüle";
  $("profileIdentityCard").hidden = !isAuthenticated;
  document.querySelectorAll("[data-profile-action]").forEach((button) => {
    button.hidden = !isAuthenticated;
  });
  $("profileLogin").hidden = isAuthenticated;
  $("profileRegister").hidden = isAuthenticated;
  $("profileLogout").hidden = !isAuthenticated;
  if ($("profileNavItem")) $("profileNavItem").hidden = !isAuthenticated;
  if ($("adminNavItem")) $("adminNavItem").hidden = !isAuthenticated || !authUser.isAdmin;
  if ($("profilePageName")) $("profilePageName").textContent = name;
  if ($("profilePageEmail")) $("profilePageEmail").textContent = isAuthenticated ? authUser.email : "Misafir olarak devam ediyorsun";
  if ($("profilePageLevel")) $("profilePageLevel").textContent = level ? `İngilizce · ${level}` : "Seviye seçilmedi";
  if ($("profileDailyPlanTitle")) $("profileDailyPlanTitle").textContent = `${dailyMinutes} dakika: ${dailyPlanTitle}`;
  if ($("profileDailyPlanCopy")) $("profileDailyPlanCopy").textContent = dailyPlanDescription;
  if ($("profileLevel")) $("profileLevel").textContent = level || "Seçilmedi";
  if ($("profileLanguage")) $("profileLanguage").textContent = `${flags[language] || flags.en} İngilizce`;
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "S";
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  return `${Array.from(parts[0])[0] || ""}${Array.from(parts[parts.length - 1])[0] || ""}`.toUpperCase();
}

function applyAvatarStyle(initials) {
  const color = authUser?.avatarColor || localStorage.getItem("subscript_avatar_color") || "violet";
  const avatarStyle = authUser?.avatarStyle || "lorelei";
  const avatarSeed = authUser?.avatarSeed || authUser?.name || initials || "subscript";
  const avatarUrl = buildDicebearUrl(avatarStyle, avatarSeed);
  const profilePhotos = {
    violet: { alt: "Priya Natarajan", src: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=160&h=160" },
    ocean: { alt: "Marcus Boyle", src: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=160&h=160" },
    sunset: { alt: "Freya Lindqvist", src: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&q=80&w=160&h=160" },
    mint: { alt: "Owen Baptiste", src: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=160&h=160" }
  };
  const profilePhoto = profilePhotos[color] || profilePhotos.violet;
  document.querySelectorAll(".avatar").forEach((avatar) => {
    avatar.replaceChildren();
    avatar.classList.remove("avatar-color-violet", "avatar-color-ocean", "avatar-color-sunset", "avatar-color-mint", "avatar-color-rose", "avatar-color-slate");
    avatar.classList.add(`avatar-color-${color}`);
    const isHeaderAvatar = avatar.id === "headerAvatar" || avatar.id === "menuAvatar";
    const image = document.createElement("img");
    image.className = isHeaderAvatar ? "avatar-image avatar-photo" : "avatar-image";
    image.src = avatarUrl;
    image.alt = `${avatarSeed} avatarı`;
    image.addEventListener("error", () => {
      image.remove();
      avatar.textContent = initials;
    }, { once: true });
    avatar.append(image);
  });
}

function buildDicebearUrl(style, seed) {
  const skin = { violet: "#754438", ocean: "#9a5f45", sunset: "#704238", mint: "#87503e", rose: "#61372e", slate: "#8b5b49" }[authUser?.avatarColor] || "#754438";
  const shirt = { violet: "#a855f7", ocean: "#38bdf8", sunset: "#f97316", mint: "#34d399", rose: "#fb7185", slate: "#64748b" }[authUser?.avatarColor] || "#a855f7";
  const hair = style === "fun-emoji" ? `<circle cx="45" cy="48" r="16" fill="#2a1816"/><circle cx="70" cy="35" r="18" fill="#2a1816"/><circle cx="95" cy="48" r="16" fill="#2a1816"/>` : style === "pixel-art" ? `<path fill="#321d1a" d="M32 48q4-28 38-28t38 28v42H32z"/>` : style === "bottts" ? `<path fill="#4f46e5" d="M28 50q5-30 42-30t42 30H28z"/><path fill="#3730a3" d="M70 42h52v12H70z"/>` : `<path fill="#35201c" d="M34 50q3-30 36-30t36 30v15H34z"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 160"><rect width="140" height="160" rx="18" fill="#edf0f2"/><path fill="${shirt}" d="M22 160q8-52 48-52t48 52z"/><circle cx="70" cy="70" r="37" fill="${skin}"/>${hair}<circle cx="57" cy="72" r="6" fill="#fff"/><circle cx="83" cy="72" r="6" fill="#fff"/><circle cx="58" cy="73" r="2"/><circle cx="84" cy="73" r="2"/><path d="M59 92q11 9 22 0" fill="none" stroke="#4b241f" stroke-width="4" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function routeForSection(section) {
  if (section === "profile") return "/profil";
  if (section === "admin") return "/admin";
  if (section === "settings") return `/settings/${settingsPageForPath(window.location.pathname)}`;
  return "/ogren";
}

function sectionForPath(pathname) {
  if (pathname === "/profil") return "profile";
  if (pathname === "/admin") return "admin";
  if (pathname === "/settings" || pathname.startsWith("/settings/") || pathname === "/ayarlar" || pathname.startsWith("/ayarlar/")) return "settings";
  return "learn";
}

function settingsPageForPath(pathname) {
  const page = pathname.split("/")[2];
  return ["account", "profile", "courses"].includes(page) ? page : "account";
}

function showSettingsPage(page = settingsPageForPath(window.location.pathname)) {
  const normalizedPage = ["account", "profile", "courses"].includes(page) ? page : "account";
  if (authUser) {
    if ($("settingsNameInput")) $("settingsNameInput").value = authUser.name || "";
    if ($("settingsDisplayNameInput")) $("settingsDisplayNameInput").value = authUser.displayName || authUser.name || "";
    if ($("settingsEmailInput")) $("settingsEmailInput").value = authUser.email || "";
  }
  document.querySelectorAll("[data-settings-page]").forEach((view) => {
    view.hidden = view.dataset.settingsPage !== normalizedPage;
  });
  document.querySelectorAll("[data-settings-link]").forEach((link) => {
    link.classList.toggle("active", link.dataset.settingsLink === normalizedPage);
  });
  const titles = { account: "Hesap", profile: "Profil", courses: "Kurslar" };
  if ($("settingsPageTitle")) $("settingsPageTitle").textContent = titles[normalizedPage];
  updateAppBreadcrumbs("settings");
}

function updateAppBreadcrumbs(section) {
  const sectionLink = $("breadcrumbSectionLink");
  const current = $("breadcrumbCurrent");
  if (!sectionLink || !current) return;
  const settingsTitles = { account: "Hesap", profile: "Profil", courses: "Kurslar" };
  const configuration = section === "settings"
    ? { label: "Ayarlar", href: "/settings/account", current: settingsTitles[settingsPageForPath(window.location.pathname)] || "Hesap" }
    : section === "profile"
      ? { label: "Hesap", href: "/profil", current: "Profil" }
      : section === "admin"
        ? { label: "Yönetim", href: "/admin", current: "Panel" }
        : { label: "Öğren", href: "/ogren", current: "Pratik" };
  sectionLink.textContent = configuration.label;
  sectionLink.href = configuration.href;
  current.textContent = configuration.current;
}

function showSection(section, updateUrl = true) {
  if (!authToken) {
    window.location.replace("/");
    return;
  }
  if (section === "admin" && !authUser?.isAdmin) {
    section = "learn";
  }
  const isProfile = section === "profile";
  const isLearn = section === "learn";
  const isAdmin = section === "admin";
  const isSettings = section === "settings";

  // Öğren rotasından başka bir sayfaya geçiliyorsa video ve döngü derhal durdurulur
  if (!isLearn) {
    stopLoopMonitor();
    if (player && typeof player.pauseVideo === "function") {
      try {
        player.pauseVideo();
      } catch (e) {}
    }
    updatePlayUI(false);
  }

  document.querySelectorAll(".side-nav-item").forEach((navItem) => {
    const active = navItem.dataset.section === section;
    navItem.classList.toggle("active", active);
    if (active) navItem.setAttribute("aria-current", "page");
    else navItem.removeAttribute("aria-current");
  });
  $("profileView").hidden = !isProfile;
  $("settingsView").hidden = !isSettings;
  $("adminView").hidden = !isAdmin;
  if ($("learnHero")) $("learnHero").hidden = !isLearn;
  document.querySelector(".lesson-head").hidden = !isLearn;
  document.querySelector(".main-layout").hidden = !isLearn;
  $("libraryTriggerBtn").hidden = !isLearn;
  $("lessonProgress").hidden = !isLearn;
  const headerTitle = document.querySelector(".header-context strong");
  if (headerTitle) headerTitle.textContent = isProfile ? "Profil" : isAdmin ? "Admin" : isSettings ? "Ayarlar" : "Öğren";
  updateAppBreadcrumbs(section);

  if (isProfile) {
    document.title = "subscript. — Profil";
    updateProfileUI();
    loadUserStats();
    loadSavedItems();
  }
  if (isSettings) {
    const pageTitles = { account: "Hesap", profile: "Profil", courses: "Kurslar" };
    const currentPage = settingsPageForPath(window.location.pathname);
    document.title = `subscript. — Ayarlar · ${pageTitles[currentPage] || "Hesap"}`;
    updateProfileUI();
    showSettingsPage(currentPage);
  }
  if (isAdmin) {
    document.title = "subscript. — Yönetim Paneli";
    loadAdminView();
  }
  if (isLearn) {
    document.title = currentClipDocTitle;
    setupCinematicOnboarding();
    ensureLearnView();
  }

  if (updateUrl && window.location.pathname !== routeForSection(section)) {
    const url = new URL(window.location);
    url.pathname = section === "settings"
      ? `/settings/${settingsPageForPath(window.location.pathname)}`
      : routeForSection(section);
    if (!isLearn) {
      url.search = ""; // Öğren menüsü haricinde arama/klip parametresi (?data=...) yer alamaz
    }
    window.history.pushState({ section }, "", url);
  } else if (!isLearn && window.location.search) {
    // Öğren haricinde sayfada kalan arama parametrelerini temizle
    const cleanUrl = new URL(window.location);
    cleanUrl.search = "";
    window.history.replaceState({ section }, "", cleanUrl);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

let adminViewLoaded = false;
let adminViewLoading = null;
let learnViewLoaded = false;
let learnViewLoading = null;

async function loadAdminView() {
  if (adminViewLoaded || adminViewLoading) return adminViewLoading;
  adminViewLoading = fetch("/admin.html")
    .then((response) => {
      if (!response.ok) throw new Error("Admin paneli yüklenemedi.");
      return response.text().then((html) => ({ html, finalUrl: response.url }));
    })
    .then(async ({ html, finalUrl }) => {
      if (new URL(finalUrl).pathname !== "/admin.html") {
        throw new Error("Admin oturumun geçersiz veya yetkin yok. Lütfen yeniden giriş yap.");
      }
      const documentFragment = new DOMParser().parseFromString(html, "text/html");
      const content = documentFragment.querySelector(".admin-content");
      const script = Array.from(documentFragment.querySelectorAll("script"))
        .find((candidate) => candidate.textContent.includes("initAdminPanel"));
      if (!content || !script) throw new Error("Admin paneli yapısı eksik.");
      $("adminView").innerHTML = content.innerHTML;
      const adminScript = document.createElement("script");
      adminScript.textContent = script.textContent;
      $("adminView").appendChild(adminScript);
      if (typeof window.initAdminPanel !== "function") {
        throw new Error("Admin paneli başlatılamadı.");
      }
      await window.initAdminPanel();
      adminViewLoaded = true;
    })
    .catch((error) => {
      $("adminView").innerHTML = `<div class="profile-section-card"><p class="feedback">${error.message}</p></div>`;
      throw error;
    })
    .finally(() => {
      adminViewLoading = null;
    });
  return adminViewLoading;
}

async function ensureLearnView() {
  if (learnViewLoaded || learnViewLoading) return learnViewLoading;
  learnViewLoading = (async () => {
    await loadCatalog();
    const params = new URLSearchParams(window.location.search);
    const isNewUser = sessionStorage.getItem("subscript_is_new_user") === "1" ||
      (authToken && authUser && !authUser.level && localStorage.getItem("subscript_onboarding_completed") !== "1");

    if (isNewUser) {
      // Yeni kayıt oldu: Sinematik karşılama ve klip seçme ekranını aç
      openCinematicOnboarding();
    } else {
      const dataFile = params.get("data") || localStorage.getItem("subscript_last_clip") || globalCatalog[0]?.id;
      if (!dataFile) {
        document.body.innerHTML = "<p style='padding:2rem'>Henüz hiç klip eklenmemiş.</p>";
        return;
      }
      await loadClip(dataFile);
    }
    learnViewLoaded = true;

  })().finally(() => {
    learnViewLoading = null;
  });
  return learnViewLoading;
}

function setupNavigation() {
  const settingsView = $("settingsView");
  const appContent = document.querySelector(".app-content");
  const appHeader = document.querySelector(".app-header");
  if (settingsView && appContent && appHeader && settingsView.parentElement !== appContent) {
    appHeader.after(settingsView);
  }

  updateProfileUI();
  applyTheme(localStorage.getItem("subscript_theme") || "light");
  $("themeToggle")?.addEventListener("change", (event) => {
    const theme = event.currentTarget.checked ? "dark" : "light";
    localStorage.setItem("subscript_theme", theme);
    applyTheme(theme);
  });
  $("headerProfileButton").addEventListener("click", () => {
    if (!authToken || !authUser) {
      openLoginModal();
      return;
    }
    const menu = $("profileMenu");
    menu.hidden = !menu.hidden;
  });
  $("profileLogin").addEventListener("click", openLoginModal);
  $("profileRegister").addEventListener("click", openRegisterModal);
  $("closeLoginButton").addEventListener("click", closeLoginModal);
  $("loginBackdrop").addEventListener("click", (event) => {
    if (event.target === $("loginBackdrop")) closeLoginModal();
  });
  $("loginForm").addEventListener("submit", submitLogin);
  $("toggleLoginPassword").addEventListener("click", () => {
    const input = $("loginPassword");
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    $("toggleLoginPassword").setAttribute("aria-label", visible ? "Şifreyi göster" : "Şifreyi gizle");
    $("toggleLoginPassword").classList.toggle("is-visible", !visible);
  });
  $("loginRegisterHint").addEventListener("click", () => {
    setLoginMode(loginMode === "register" ? "login" : "register");
    setLoginError("loginSubmitError", "");
  });
  $("forgotPasswordButton").addEventListener("click", async () => {
    const email = $("loginEmail").value.trim();
    if (!email || !email.includes("@")) {
      setLoginError("loginEmailError", "Sıfırlama linki için geçerli e-postanızı yazınız.");
      return;
    }
    try {
      setLoginBusy(true);
      const res = await apiRequest("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email })
      });
      setLoginError("loginSubmitError", res.message || "Sıfırlama bağlantısı gönderildi.");
    } catch (err) {
      setLoginError("loginSubmitError", err.message || "İşlem başarısız.");
    } finally {
      setLoginBusy(false);
    }
  });

  const setupGoogleLoginButton = async () => {
    const button = $("googleLoginButton");
    if (!button) return;
    try {
      const cfg = await apiRequest("/api/config/auth");
      const googleClientId = cfg?.googleClientId || "";
      if (!googleClientId) return;
      for (let attempt = 0; attempt < 60 && !window.google?.accounts?.id; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!window.google?.accounts?.id) throw new Error("Google giriş hizmeti yüklenemedi.");

      google.accounts.id.initialize({
        client_id: googleClientId,
        auto_select: false,
        callback: async (response) => {
          try {
            setLoginBusy(true);
            const result = await apiRequest("/api/auth/google", {
              method: "POST",
              body: JSON.stringify({ credential: response.credential })
            });
            authToken = "cookie";
            authUser = result.user;
            if (authUser.name) localStorage.setItem("subscript_name", authUser.name);
            closeLoginModal();
            updateProfileUI();
            await loadCatalog();
          } catch (err) {
            setLoginError("loginSubmitError", err.message || "Google girişi doğrulanamadı.");
          } finally {
            setLoginBusy(false);
          }
        }
      });
      google.accounts.id.renderButton(button, {
        type: "standard",
        theme: "filled_black",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "center",
        width: Math.min(400, Math.max(200, Math.round(button.getBoundingClientRect().width))),
        locale: "tr"
      });
    } catch (err) {
      console.error("Google giriş düğmesi hazırlanamadı:", err);
    }
  };
  setupGoogleLoginButton();

  const handleAppleLogin = async () => {
    try {
      setLoginBusy(true);
      throw new Error("Apple ile giriş henüz desteklenmiyor. Lütfen e-posta ile giriş yapın.");
    } catch (err) {
      setLoginError("loginSubmitError", err.message || "Apple girişi başarısız.");
    } finally {
      setLoginBusy(false);
    }
  };

  $("appleLoginButton").addEventListener("click", handleAppleLogin);
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".header-profile-wrap")) $("profileMenu").hidden = true;
  });
  document.querySelectorAll(".side-nav-item, [data-profile-action], .profile-action-button").forEach((item) => {
    item.addEventListener("click", (event) => {
      if (item.tagName === "A") {
        event.preventDefault();
      }
      const section = item.dataset.section || item.dataset.profileAction;
      $("profileMenu").hidden = true;
      if (section === "settings") {
        openSettingsModal("account");
      } else if (section === "learn" || section === "profile" || section === "admin") {
        showSection(section);
      }
    });
  });
  window.addEventListener("popstate", () => showSection(sectionForPath(window.location.pathname), false));
  // ── Ayarlar route yönetimi ────────────────────────────────────────────────
  const openSettingsModal = (page = "account") => {
    if (!authToken) {
      window.location.replace("/");
      return;
    }
    $("profileMenu").hidden = true;
    $("settingsNameInput").value = authUser?.name || localStorage.getItem("subscript_name") || "";
    if ($("settingsDisplayNameInput")) $("settingsDisplayNameInput").value = authUser?.displayName || authUser?.name || "";
    if ($("settingsEmailInput")) $("settingsEmailInput").value = authUser?.email || "";
    document.querySelectorAll("[data-avatar-color]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.avatarColor === (authUser?.avatarColor || "violet"));
    });
    if ($("avatarSeedInput")) $("avatarSeedInput").value = authUser?.avatarSeed || authUser?.name || "";
    document.querySelectorAll("[data-avatar-style]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.avatarStyle === (authUser?.avatarStyle || "lorelei"));
    });
    updateAvatarGeneratorPreview();
    $("settingsCurrentPass").value = "";
    $("settingsNewPass").value = "";
    $("settingsPassMsg").textContent = "";

    const plan = (authUser?.plan || "free").toUpperCase();
    const badge = $("settingsPlanBadge");
    if (badge) badge.textContent = "ÜCRETSİZ";
    const upBtn = $("upgradePlanBtn");
    if (upBtn) {
      upBtn.textContent = plan === "PRO" ? "Aboneliğiniz Aktif (Pro)" : "Pro Plana Yükselt (Stripe)";
      upBtn.disabled = plan === "PRO";
    }
    const verification = $("verificationStatus");
    if (verification) verification.textContent = authUser?.emailVerified ? "E-posta adresin doğrulandı." : "E-posta adresin henüz doğrulanmadı.";
    if ($("resendVerificationBtn")) $("resendVerificationBtn").hidden = Boolean(authUser?.emailVerified);

    const url = new URL(window.location);
    url.pathname = `/settings/${page}`;
    url.search = "";
    window.history.pushState({ section: "settings", page }, "", url);
    showSection("settings", false);
  };

  // İsim güncelleme formu
  if ($("updateNameForm")) {
    $("updateNameForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const newName = $("settingsNameInput").value.trim();
      const displayName = $("settingsDisplayNameInput")?.value.trim() || newName;
      const email = $("settingsEmailInput")?.value.trim();
      if (!newName) return;
      try {
        const res = await apiRequest("/api/profile/update", {
          method: "POST",
          body: JSON.stringify({
            name: newName,
            displayName,
            email,
            avatarColor: authUser?.avatarColor || localStorage.getItem("subscript_avatar_color") || "violet"
          })
        });
        authUser = res.user;
        localStorage.setItem("subscript_name", newName);
        localStorage.setItem("subscript_avatar_color", authUser.avatarColor);
        updateProfileUI();
        alert("Adınız başarıyla güncellendi.");
      } catch (err) {
        alert("Hata: " + err.message);
      }
    });
  }

  if ($("resendVerificationBtn")) $("resendVerificationBtn").addEventListener("click", async () => {
    try { await apiRequest("/api/auth/resend-verification", { method: "POST" }); showAppNotice("Doğrulama e-postası gönderildi."); } catch (error) { showAppNotice(error.message); }
  });
  if ($("exportDataBtn")) $("exportDataBtn").addEventListener("click", async () => {
    const password = prompt("Verilerini dışa aktarmak için şifreni yaz:");
    if (!password) return;
    try {
      const data = await apiRequest("/api/profile/export", { method: "POST", body: JSON.stringify({ password }) });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      link.download = "subscript-verilerim.json"; link.click(); URL.revokeObjectURL(link.href);
    } catch (error) { showAppNotice(error.message); }
  });
  if ($("deleteAccountBtn")) $("deleteAccountBtn").addEventListener("click", async () => {
    const password = prompt("Hesabını kalıcı olarak silmek için şifreni yaz:");
    if (!password) return;
    try { await apiRequest("/api/profile", { method: "DELETE", body: JSON.stringify({ password }) }); window.location.href = "/"; } catch (error) { showAppNotice(error.message); }
  });

  document.querySelectorAll("[data-avatar-color]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!authUser) return;
      try {
        const res = await apiRequest("/api/profile/update", {
          method: "POST",
          body: JSON.stringify({
            name: authUser.name,
            avatarColor: button.dataset.avatarColor
          })
        });

        authUser = res.user;
        localStorage.setItem("subscript_avatar_color", authUser.avatarColor);
        document.querySelectorAll("[data-avatar-color]").forEach((item) => {
          item.classList.toggle("selected", item === button);
        });
        updateProfileUI();
      } catch (error) {
        alert("Avatar rengi güncellenemedi: " + error.message);
      }
    });
  });

  function updateAvatarGeneratorPreview() {
    const preview = $("avatarGeneratorPreview");
    if (!preview) return;
    const selectedStyle = document.querySelector("[data-avatar-style].selected")?.dataset.avatarStyle || "lorelei";
    const seed = $("avatarSeedInput")?.value.trim() || authUser?.name || "subscript";
    preview.replaceChildren();
    const image = document.createElement("img");
    image.className = "avatar-image";
    image.src = buildDicebearUrl(selectedStyle, seed);
    image.alt = "Avatar önizlemesi";
    image.addEventListener("error", () => {
      image.remove();
      preview.textContent = getInitials(seed);
    }, { once: true });
    preview.append(image);
  }

  document.querySelectorAll("[data-avatar-style]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-avatar-style]").forEach((item) => item.classList.remove("selected"));
      button.classList.add("selected");
      updateAvatarGeneratorPreview();
    });
  });
  document.querySelectorAll("[data-avatar-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll("[data-avatar-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      document.querySelectorAll("[data-avatar-panel]").forEach((panel) => panel.classList.toggle("active", panel.dataset.avatarPanel === tab.dataset.avatarTab));
    });
  });
  if ($("avatarSeedInput")) $("avatarSeedInput").addEventListener("input", updateAvatarGeneratorPreview);
  if ($("randomAvatarSeed")) {
    $("randomAvatarSeed").addEventListener("click", () => {
      const seed = `subscript-${Math.random().toString(36).slice(2, 8)}`;
      $("avatarSeedInput").value = seed;
      updateAvatarGeneratorPreview();
    });
  }
  if ($("saveAvatarButton")) {
    $("saveAvatarButton").addEventListener("click", async () => {
      if (!authUser) return;
      const message = $("avatarSaveMessage");
      const avatarSeed = $("avatarSeedInput").value.trim();
      const avatarStyle = document.querySelector("[data-avatar-style].selected")?.dataset.avatarStyle || "lorelei";
      if (!avatarSeed) {
        message.textContent = "Avatar adı boş bırakılamaz.";
        return;
      }
      try {
        message.style.color = "var(--muted)";
        message.textContent = "Kaydediliyor…";
        const res = await apiRequest("/api/profile/update", {
          method: "POST",
          body: JSON.stringify({
            name: authUser.name,
            avatarColor: authUser.avatarColor || "violet",
            avatarStyle,
            avatarSeed
          })
        });
        authUser = res.user;
        updateProfileUI();
        message.style.color = "#10b981";
        message.textContent = "Avatarın kaydedildi.";
      } catch (error) {
        message.style.color = "#ef4444";
        message.textContent = error.message;
      }
    });
  }

  // Şifre değiştirme formu
  if ($("updatePasswordForm")) {
    $("updatePasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const currentPassword = $("settingsCurrentPass").value;
      const newPassword = $("settingsNewPass").value;
      const msgEl = $("settingsPassMsg");

      if (newPassword.length < 8) {
        msgEl.textContent = "Yeni şifre en az 8 karakter olmalı.";
        return;
      }
      try {
        msgEl.style.color = "var(--muted)";
        msgEl.textContent = "Güncelleniyor…";
        const res = await apiRequest("/api/profile/password", {
          method: "POST",
          body: JSON.stringify({ currentPassword, newPassword })
        });
        msgEl.style.color = "#10b981";
        msgEl.textContent = res.message || "Şifreniz değiştirildi.";
        $("settingsCurrentPass").value = "";
        $("settingsNewPass").value = "";
      } catch (err) {
        msgEl.style.color = "#ef4444";
        msgEl.textContent = err.message;
      }
    });
  }

  // Ödeme sağlayıcısı Checkout Form'u
  if ($("upgradePlanBtn")) {
    $("upgradePlanBtn").addEventListener("click", async () => {
      try {
        const res = await apiRequest("/api/subscription/create-checkout-session", {
          method: "POST",
          body: JSON.stringify({ plan: "pro_monthly" })
        });

        if (res.url) {
          window.location.href = res.url;
        } else if (res.htmlContent) {
          const backdrop = document.createElement("div");
          backdrop.className = "payment-form-backdrop";
          backdrop.innerHTML = `<section class="payment-form-card" role="dialog" aria-modal="true" aria-label="Güvenli ödeme"><button type="button" aria-label="Kapat">×</button><div class="iyzico-form-slot"></div></section>`;
          backdrop.querySelector(".iyzico-form-slot").innerHTML = res.htmlContent;
          backdrop.querySelector("button")?.addEventListener("click", () => backdrop.remove());
          document.body.append(backdrop);
        }
      } catch (err) {
        alert("Abonelik hatası: " + err.message);
      }
    });
  }

  if ($("billingProfileForm")) {
    apiRequest("/api/billing-profile").then(({ profile }) => {
      if (!profile) return;
      $("billingPhone").value = profile.phone || "";
      $("billingIdentityNumber").value = profile.identityNumber || "";
      $("billingCity").value = profile.city || "";
      $("billingZipCode").value = profile.zipCode || "";
      $("billingAddress").value = profile.address || "";
    }).catch(() => {});
    $("billingProfileForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await apiRequest("/api/billing-profile", { method: "POST", body: JSON.stringify({
          phone: $("billingPhone").value, identityNumber: $("billingIdentityNumber").value,
          city: $("billingCity").value, zipCode: $("billingZipCode").value, address: $("billingAddress").value
        }) });
        showAppNotice("Fatura profili kaydedildi.", "success");
      } catch (error) { showAppNotice(error.message || "Fatura profili kaydedilemedi.", "error"); }
    });
  }

  document.querySelectorAll("[data-settings-link]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      openSettingsModal(link.dataset.settingsLink);
    });
  });
  if ($("settingsLogout")) $("settingsLogout").addEventListener("click", () => $("profileLogout").click());
  $("profileLogout").addEventListener("click", async () => {
    try {
      if (authToken) await apiRequest("/api/auth/session", { method: "DELETE" });
    } catch (error) {
      console.error("Oturum sunucudan silinemedi:", error);
    } finally {
      authToken = "";
      authUser = null;
      localStorage.removeItem("subscript_name");
      localStorage.removeItem("subscript_level");
      localStorage.removeItem("subscript_avatar_color");
      $("profileMenu").hidden = true;
      window.location.href = "/";
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && loginBackdrop.classList.contains("open")) closeLoginModal();
  });
}

function runLevelTest() {
  const questions = [
    { text: "She ___ to work every day.", options: ["go", "goes", "going"], answer: "goes", level: "A2" },
    { text: "I have lived here ___ 2020.", options: ["for", "since", "during"], answer: "since", level: "B1" },
    { text: "If I had known, I ___ you.", options: ["would tell", "would have told", "will tell"], answer: "would have told", level: "B2" }
  ];
  let index = 0;
  let score = 0;
  const renderQuestion = () => {
    const question = questions[index];
    $("testQuestion").textContent = question.text;
    $("testOptions").innerHTML = question.options.map((option) => `<button type="button">${option}</button>`).join("");
    $("testOptions").querySelectorAll("button").forEach((button) => button.addEventListener("click", () => {
      if (button.textContent === question.answer) score += 1;
      index += 1;
      if (index < questions.length) renderQuestion();
      else saveLevel(score === 0 ? "A1" : questions[score - 1].level);
    }));
  };
  renderQuestion();
}

async function openLibraryModal() {
  const modal = $("libraryModal");
  if (!modal || modal.open) return;

  libraryPage = 1;
  renderLibraryGrid();
  modal.querySelector(".library-card").scrollTop = 0;
  modal.showModal();

  try {
    await loadCatalog();
    if (modal.open) renderLibraryGrid();
  } catch {
    if (modal.open && !globalCatalog.length) {
      $("libraryGrid").innerHTML = '<p class="library-empty" role="status">Klip kütüphanesi yüklenemedi. Lütfen tekrar dene.</p>';
    }
  }
}

function closeLibraryModal() {
  const modal = $("libraryModal");
  if (modal?.open) modal.close();
}

function renderLibraryGrid() {
  const grid = $("libraryGrid");
  const pagination = $("libraryPagination");
  if (!grid) return;

  const normalizedQuery = libraryQuery.toLowerCase().trim();
  const filteredCatalog = globalCatalog.filter((item) => {
    const level = String(item.level || "B1").toUpperCase();
    const matchesLevel = libraryLevel === "all" || level === libraryLevel;
    const duration = Number(item.durationSeconds || 0);
    const matchesTopic = libraryTopic === "all" || item.topic === libraryTopic;
    const matchesAccent = libraryAccent === "all" || item.accent === libraryAccent;
    const matchesDifficulty = libraryDifficulty === "all" || item.difficulty === libraryDifficulty;
    const matchesDuration = libraryDuration === "all" || (libraryDuration === "short" && duration < 120) || (libraryDuration === "medium" && duration >= 120 && duration <= 240) || (libraryDuration === "long" && duration > 240);
    const matchesQuery = !normalizedQuery ||
      `${item.title || ""} ${item.topic || ""}`.toLowerCase().includes(normalizedQuery);
    return matchesLevel && matchesTopic && matchesAccent && matchesDifficulty && matchesDuration && matchesQuery;
  });

  if (filteredCatalog.length === 0) {
    const emptyMessage = globalCatalog.length === 0
      ? "Henüz kayıtlı klip bulunmuyor."
      : "Bu filtrelerle eşleşen klip bulunamadı.";
    grid.innerHTML = `<p class="library-empty" role="status">${emptyMessage}</p>`;
    if (pagination) pagination.hidden = true;
    return;
  }

  const totalPages = Math.ceil(filteredCatalog.length / LIBRARY_PAGE_SIZE);
  libraryPage = Math.min(Math.max(1, libraryPage), totalPages);
  const pageItems = filteredCatalog.slice((libraryPage - 1) * LIBRARY_PAGE_SIZE, libraryPage * LIBRARY_PAGE_SIZE);

  grid.innerHTML = pageItems
    .map((item) => {
      const isCurrent = item.id === currentDataFile;
      const thumbUrl = `https://img.youtube.com/vi/${item.youtubeId}/mqdefault.jpg`;
      const dur = stamp(item.durationSeconds || 0);
      const rawLevel = String(item.level || "B1").toUpperCase();
      const level = ["A1", "A2", "B1", "B2", "C1"].includes(rawLevel) ? rawLevel : "B1";

      return `
        <button type="button" class="clip-card-item${isCurrent ? " is-current" : ""}" data-id="${escapeHtml(item.id)}"${isCurrent ? ' aria-current="true"' : ""}>
          <div class="clip-thumb-wrap">
            <img class="clip-thumb-img" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" />
            <span class="clip-level-badge level-${level.toLowerCase()}">${escapeHtml(level)}</span>
            <span class="clip-duration-badge">${dur}</span>
          </div>
          <div class="clip-card-body">
            <h4 class="clip-card-title">${escapeHtml(item.title)} <span class="clip-card-level-tag">· ${escapeHtml(level)}</span></h4>
            <div class="clip-card-meta">
              <span>${item.groupCount || "?"} Parça</span>
              <span>${item.sentenceCount || "?"} Cümle</span>
              <span>${escapeHtml(item.accent === "british" ? "Britanya" : "Amerikan")} · ${escapeHtml(item.difficulty === "easy" ? "Kolay" : item.difficulty === "hard" ? "Zor" : "Orta")}</span>
            </div>
          </div>
        </button>
      `;
    })
    .join("");

  grid.querySelectorAll(".clip-card-item").forEach((card) => {
    card.addEventListener("click", () => {
      const targetId = card.dataset.id;
      if (targetId) {
        closeLibraryModal();
        if (targetId !== currentDataFile) {
          switchClip(targetId);
        }
      }
    });
  });

  renderLibraryPagination(totalPages);
}

function renderLibraryPagination(totalPages) {
  const pagination = $("libraryPagination");
  if (!pagination) return;
  if (totalPages <= 1) {
    pagination.hidden = true;
    pagination.replaceChildren();
    return;
  }
  const leftArrow = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>`;
  const rightArrow = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clip-rule="evenodd"/></svg>`;
  pagination.hidden = false;
  pagination.innerHTML = `<ul>
    <li><button type="button" data-library-page="${libraryPage - 1}" aria-label="Önceki sayfa" ${libraryPage === 1 ? "disabled" : ""}>${leftArrow}</button></li>
    ${Array.from({ length: totalPages }, (_, index) => {
      const page = index + 1;
      return `<li${page === libraryPage ? ' aria-current="page"' : ""}><button type="button" data-library-page="${page}" ${page === libraryPage ? 'aria-current="page"' : ""}>${page}</button></li>`;
    }).join("")}
    <li><button type="button" data-library-page="${libraryPage + 1}" aria-label="Sonraki sayfa" ${libraryPage === totalPages ? "disabled" : ""}>${rightArrow}</button></li>
  </ul>`;
  pagination.querySelectorAll("button[data-library-page]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      libraryPage = Number(button.dataset.libraryPage);
      renderLibraryGrid();
      $("libraryGrid")?.querySelector(".clip-card-item")?.focus();
    });
  });
}

async function switchClip(dataFile) {
  // Önceki oynatıcıyı durdur
  stopLoopMonitor();
  if (player && typeof player.pauseVideo === "function") {
    player.pauseVideo();
  }
  // URL parametresini güncelle
  const url = new URL(window.location);
  url.searchParams.set("data", dataFile);
  window.history.pushState({}, "", url);

  currentStreak = 0;
  firstTrySuccessCount = 0;
  updateStreakUI();

  setAppLoading(true, "Klip yükleniyor…");
  try {
    await loadClip(dataFile);
  } finally {
    setAppLoading(false);
  }
}

// ─── Data Loading ─────────────────────────────────────────────────────────────
async function loadClip(dataFile) {
  const loadSequence = ++clipLoadSequence;
  clipLoading = true;
  updateResetClipButton();
  try {
    await loadClipData(dataFile, loadSequence);
  } finally {
    if (loadSequence === clipLoadSequence) {
      clipLoading = false;
      updateResetClipButton();
    }
  }
}

async function loadClipData(dataFile, loadSequence) {
  const data = await apiRequest(`/api/clips/${encodeURIComponent(dataFile)}`);
  if (pendingClipReset?.clipId === dataFile) await pendingClipReset.request.catch(() => {});
  const progressData = authToken
    ? await apiRequest(`/api/progress/${encodeURIComponent(dataFile)}`)
    : { progress: [], progressRevision: 0 };
  if (loadSequence !== clipLoadSequence) return;

  currentDataFile = dataFile;
  localStorage.setItem("subscript_last_clip", dataFile);
  progressRevision = progressData.progressRevision ?? 0;
  groups = data.groups;
  completedGroups = new Set(
    progressData.progress
      .filter((entry) => entry.completed)
      .map((entry) => Number(entry.group_index))
      .filter((index) => Number.isInteger(index) && index >= 0 && index < groups.length)
  );
  const firstIncomplete = groups.findIndex((_, index) => !completedGroups.has(index));
  furthestGroup = Math.min(
    groups.length - 1,
    Math.max(0, ...completedGroups, firstIncomplete === -1 ? groups.length - 1 : firstIncomplete)
  );
  const savedGroup = Number(localStorage.getItem(`subscript_last_group_${dataFile}`));
  const hasSavedGroup = Number.isInteger(savedGroup) &&
    savedGroup >= 0 &&
    savedGroup <= furthestGroup;
  current = hasSavedGroup
    ? savedGroup
    : firstIncomplete === -1
      ? groups.length - 1
      : firstIncomplete;
  $("clipTitle").textContent = data.title;
  if ($("heroClipTitle")) $("heroClipTitle").textContent = data.title;
  if ($("learnHero")) $("learnHero").style.setProperty("--hero-image", `url("https://img.youtube.com/vi/${data.youtubeId}/maxresdefault.jpg")`);

  const catalogItem = globalCatalog.find((c) => c.id === dataFile);
  const level = (catalogItem && catalogItem.level) || data.level || "B1";

  currentClipDocTitle = `subscript. — ${data.title} (${level})`;
  if (sectionForPath(window.location.pathname) === "learn") {
    document.title = currentClipDocTitle;
  }

  render();
  if (player && playerReady) {
    stopLoopMonitor();
    updatePlayUI(false);
    $("listenButtonText").textContent = "Yükleniyor…";
    player.loadVideoById(data.youtubeId);
  } else {
    initYouTube(data.youtubeId);
  }
  setupKeyboardShortcuts();
}

async function init() {
  const authenticated = await ensureAuthenticated();
  if (!authenticated) {
    window.location.replace("/");
    return;
  }
  setupAuth();
  setupNavigation();
  const requestedSection = sectionForPath(window.location.pathname);
  showSection(requestedSection === "admin" && !authUser?.isAdmin ? "learn" : requestedSection, false);
  updateProfileUI();
  if (authBackdrop) authBackdrop.classList.remove("open");

  // E-posta doğrulama banner'ı
  if (authUser && !authUser.emailVerified) {
    const banner = document.createElement('div');
    banner.id = 'verifyBanner';
    banner.style.cssText = 'background:#f97316;color:#fff;text-align:center;padding:8px 16px;font-size:13px;font-weight:600;cursor:default;';
    banner.textContent = '📧 E-posta adresinizi doğrulamanız gerekmektedir. Gelen kutunuzu kontrol edin.';
    document.body.prepend(banner);
  }
  if (requestedSection === "admin") {
    if (authUser?.isAdmin) {
      await loadAdminView();
    }
    return;
  }
  if (requestedSection === "learn") {
    setupCinematicOnboarding();
    await ensureLearnView();
  }
  // Event listeners for Library
  if ($("libraryTriggerBtn")) $("libraryTriggerBtn").addEventListener("click", openLibraryModal);
  if ($("changeClipLink")) $("changeClipLink").addEventListener("click", openLibraryModal);
  if ($("saveClipBtn")) $("saveClipBtn").addEventListener("click", async () => {
    const button = $("saveClipBtn");
    const state = savedClipState;
    if (!state || state.clip !== currentDataFile || state.token !== authToken || savingClip) return;
    savingClip = true;
    button.disabled = true;
    try {
      if (state.id) {
        await apiRequest(`/api/saved-items/${encodeURIComponent(state.id)}`, { method: "DELETE" });
        showAppNotice("Klip kayıtlardan kaldırıldı.", "success");
      } else {
        await saveStudyItem("clip");
      }
    } catch (error) { showAppNotice(error.message || "İşlem tamamlanamadı.", "error"); }
    finally {
      savingClip = false;
      await renderSaveStudyTools();
    }
  });
  if ($("closeLibraryBtn")) $("closeLibraryBtn").addEventListener("click", closeLibraryModal);
  if ($("libraryModal")) {
    $("libraryModal").addEventListener("click", (e) => {
      if (e.target === $("libraryModal")) closeLibraryModal();
    });
  }
  if ($("librarySearch")) {
    $("librarySearch").addEventListener("input", (event) => {
      libraryQuery = event.target.value;
      libraryPage = 1;
      renderLibraryGrid();
    });
  }
  if ($("libraryLevelFilter")) {
    $("libraryLevelFilter").addEventListener("change", (event) => {
      libraryLevel = event.target.value;
      libraryPage = 1;
      renderLibraryGrid();
    });
  }
  [["libraryTopicFilter", "libraryTopic"], ["libraryAccentFilter", "libraryAccent"], ["libraryDurationFilter", "libraryDuration"], ["libraryDifficultyFilter", "libraryDifficulty"]].forEach(([id, state]) => {
    $(id)?.addEventListener("change", (event) => {
      if (state === "libraryTopic") libraryTopic = event.target.value;
      if (state === "libraryAccent") libraryAccent = event.target.value;
      if (state === "libraryDuration") libraryDuration = event.target.value;
      if (state === "libraryDifficulty") libraryDifficulty = event.target.value;
      libraryPage = 1;
      renderLibraryGrid();
    });
  });
  if ($("heroStartButton")) {
    $("heroStartButton").addEventListener("click", () => {
      $("mainLayout").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
  if ($("heroPlayButton")) {
    $("heroPlayButton").addEventListener("click", () => {
      $("mainLayout").scrollIntoView({ behavior: "smooth", block: "start" });
      play(true);
    });
  }

}

// ─── Sinematik Karşılama & Başlangıç Kütüphanesi ─────────────────────────────
const LEVEL_RANKS = { "A1": 0, "A2": 1, "B1": 2, "B2": 3, "C1": 4 };
let cinematicSelectedLevel = null;
let cinematicLearningGoal = "listening";
let cinematicDailyMinutes = 10;

function setupCinematicOnboarding() {
  const modal = $("cinematicOnboardingModal");
  if (!modal) return;

  const step1 = $("cinematicStep1");
  const step2 = $("cinematicStep2");
  const step3 = $("cinematicStep3");
  const closeBtn = $("closeCinematicBtn");
  const levelCards = document.querySelectorAll("[data-cinematic-level]");
  const levelNextBtn = $("cinematicLevelNextBtn");
  const favNextBtn = $("cinematicFavNextBtn");
  const favBackBtn = $("cinematicFavBackBtn");
  const favSkipBtn = $("cinematicFavSkipBtn");
  const libBackBtn = $("cinematicLibBackBtn");
  const favInput = $("cinematicFavMediaInput");
  const goalOptions = document.querySelectorAll("[data-learning-goal]");
  const minuteOptions = document.querySelectorAll("[data-daily-minutes]");

  function setStep(stepNum) {
    if (step1) step1.hidden = stepNum !== 1;
    if (step2) step2.hidden = stepNum !== 2;
    if (step3) step3.hidden = stepNum !== 3;

    document.querySelectorAll(".cinematic-step-item").forEach((item) => {
      const num = Number(item.dataset.stepIndicator);
      item.classList.toggle("active", num === stepNum);
    });
    const progress = $("cinematicStepProgress");
    if (progress) progress.style.width = `${((stepNum - 1) / 2) * 100}%`;

    if (stepNum === 2 && favInput) {
      window.setTimeout(() => favInput.focus(), 120);
    }
    if (stepNum === 3) {
      renderCinematicCatalog(cinematicSelectedLevel);
    }
  }

  levelCards.forEach((card) => {
    card.addEventListener("click", () => {
      levelCards.forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
      cinematicSelectedLevel = card.dataset.cinematicLevel;
      if (levelNextBtn) levelNextBtn.disabled = false;
    });
  });

  goalOptions.forEach((option) => {
    option.addEventListener("click", () => {
      cinematicLearningGoal = option.dataset.learningGoal || "listening";
      goalOptions.forEach((item) => item.classList.toggle("active", item === option));
    });
  });

  minuteOptions.forEach((option) => {
    option.addEventListener("click", () => {
      cinematicDailyMinutes = Number(option.dataset.dailyMinutes) || 10;
      minuteOptions.forEach((item) => item.classList.toggle("active", item === option));
    });
  });

  if (levelNextBtn) {
    levelNextBtn.addEventListener("click", () => {
      if (!cinematicSelectedLevel) return;
      saveLevel(cinematicSelectedLevel).catch(() => {});
      setStep(3);
    });
  }

  if (favBackBtn) favBackBtn.addEventListener("click", () => setStep(1));
  if (libBackBtn) libBackBtn.addEventListener("click", () => setStep(1));

  async function finishStep2(skipMedia) {
    const favMedia = skipMedia ? "" : (favInput ? favInput.value.trim() : "");
    try {
      const preferences = await apiRequest("/api/profile/learning-preferences", {
        method: "POST",
        body: JSON.stringify({ learningGoal: cinematicLearningGoal, dailyMinutes: cinematicDailyMinutes })
      });
      if (preferences?.user) authUser = preferences.user;
    } catch {}
    if (favMedia) {
      try {
        apiRequest("/api/profile/favorite-media", {
          method: "POST",
          body: JSON.stringify({ media: favMedia })
        }).catch(() => {});
      } catch {}
    }
    if (cinematicSelectedLevel) {
      try {
        saveLevel(cinematicSelectedLevel).catch(() => {});
      } catch {}
    }
    setStep(3);
  }

  if (favNextBtn) favNextBtn.addEventListener("click", () => finishStep2(false));
  if (favSkipBtn) favSkipBtn.addEventListener("click", () => finishStep2(true));

  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      closeCinematicOnboarding();
      if (!currentDataFile && globalCatalog.length) {
        loadClip(globalCatalog[0].id);
      }
    });
  }
}

function openCinematicOnboarding() {
  const modal = $("cinematicOnboardingModal");
  if (!modal) return;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  if (authUser?.level) {
    cinematicSelectedLevel = authUser.level;
    const nextButton = $("cinematicLevelNextBtn");
    if (nextButton) nextButton.disabled = false;
    document.querySelectorAll("[data-cinematic-level]").forEach((c) => {
      c.classList.toggle("active", c.dataset.cinematicLevel === authUser.level);
    });
  }
  if (authUser?.learningGoal) {
    cinematicLearningGoal = authUser.learningGoal;
    document.querySelectorAll("[data-learning-goal]").forEach((option) => {
      option.classList.toggle("active", option.dataset.learningGoal === cinematicLearningGoal);
    });
  }
  if (authUser?.dailyMinutes) {
    cinematicDailyMinutes = authUser.dailyMinutes;
    document.querySelectorAll("[data-daily-minutes]").forEach((option) => {
      option.classList.toggle("active", Number(option.dataset.dailyMinutes) === cinematicDailyMinutes);
    });
  }
}

function closeCinematicOnboarding() {
  const modal = $("cinematicOnboardingModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

async function renderCinematicCatalog(userLevel) {
  const chosenTag = $("cinematicChosenLevelTag");
  if (chosenTag) chosenTag.textContent = userLevel;

  const recGrid = $("cinematicRecommendedGrid");
  const allGrid = $("cinematicAllGrid");
  if (!recGrid || !allGrid) return;

  if (!globalCatalog || !globalCatalog.length) {
    try {
      await loadCatalog();
    } catch {}
  }

  recGrid.innerHTML = "";
  allGrid.innerHTML = "";

  const userRank = LEVEL_RANKS[userLevel] ?? 2;
  const recommended = [];
  const allClips = [...globalCatalog];

  globalCatalog.forEach((clip) => {
    const clipLevel = clip.level || "B1";
    const clipRank = LEVEL_RANKS[clipLevel] ?? 2;
    const diff = clipRank - userRank;

    if (Math.abs(diff) <= 1) {
      recommended.push({ clip, diff });
    }
  });

  recommended.sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff));

  function createCard(clip, badgeText, badgeClass) {
    const el = document.createElement("div");
    el.className = "cinematic-clip-item";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.innerHTML = `
      <div class="cinematic-clip-thumb">
        <img src="https://img.youtube.com/vi/${escapeHtml(clip.youtubeId)}/mqdefault.jpg" alt="${escapeHtml(clip.title)}" loading="lazy" />
        <span class="cinematic-clip-badge ${badgeClass}">${badgeText}</span>
      </div>
      <div class="cinematic-clip-meta">
        <strong>${escapeHtml(clip.title)}</strong>
        <small>${escapeHtml(clip.level || "B1")} · ${escapeHtml(clip.sentenceCount || clip.groupCount || "10+")} parça</small>
        <div class="cinematic-clip-btn">
          <span>Bu kliple başla</span>
          <span>↗</span>
        </div>
      </div>
    `;

    const selectClip = async () => {
      closeCinematicOnboarding();
      localStorage.setItem("subscript_onboarding_completed", "1");
      sessionStorage.removeItem("subscript_is_new_user");
      await loadClip(clip.id);
      const url = new URL(window.location);
      url.searchParams.set("data", clip.id);
      window.history.replaceState({}, "", url);
    };

    el.addEventListener("click", selectClip);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectClip();
      }
    });
    return el;
  }

  recommended.forEach(({ clip, diff }) => {
    let badgeText = `${clip.level || "B1"} · Tam Seviyen`;
    let badgeClass = "match";
    if (diff === 1) {
      badgeText = `${clip.level} · Bir Tık Zorlayıcı (+1)`;
      badgeClass = "challenge";
    } else if (diff === -1) {
      badgeText = `${clip.level} · Rahat Başlangıç (-1)`;
      badgeClass = "easy";
    }
    recGrid.appendChild(createCard(clip, badgeText, badgeClass));
  });

  allClips.forEach((clip) => {
    allGrid.appendChild(createCard(clip, clip.level || "B1", ""));
  });
}

// ─── YouTube IFrame API ───────────────────────────────────────────────────────
function observePlayerSize() {
  const stage = $("videoStage");
  const frame = player.getIframe();
  const viewport = window.visualViewport;
  let deviceWidth = 0;

  // An oversized emulated frame expands Chrome's layout viewport. Keep
  // the fixed controls aligned with the visible part while scrolling.
  function syncViewport() {
    if (!stage.classList.contains("scaled-embed") || !viewport) return;
    document.body.style.setProperty("--visible-bottom", (viewport.offsetTop + viewport.height) + "px");
    document.body.style.setProperty("--visible-width", viewport.width + "px");
  }

  function syncSize() {
    // Native high-DPI screens already supply the expected physical width.
    // In Chromium emulation a cross-origin frame may render at a fraction of it.
    const expected = stage.getBoundingClientRect().width * window.devicePixelRatio;
    const scale = deviceWidth && expected > deviceWidth + 1 ? expected / deviceWidth : 1;
    stage.classList.toggle("scaled-embed", scale > 1);
    frame.style.width = frame.style.height = scale > 1 ? (scale * 100) + "%" : "";
    syncViewport();
  }

  const observer = new ResizeObserver(([entry]) => {
    deviceWidth = entry.devicePixelContentBoxSize?.[0]?.inlineSize;
    syncSize();
  });
  observer.observe(stage);
  window.addEventListener("resize", syncSize);
  viewport?.addEventListener("resize", syncViewport);
  viewport?.addEventListener("scroll", syncViewport);
}

function initYouTube(videoId) {
  const createPlayer = () => {
    player = new YT.Player("youtubePlayer", {
      width: "100%",
      height: "100%",
      videoId,
      playerVars: {
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        cc_load_policy: 0,
        cc_lang_pref: "none"
      },
      events: {
        onReady: () => {
          playerReady = true;
          observePlayerSize();
          disableSubtitles();
          if (sectionForPath(window.location.pathname) === "learn") {
            play();
          }
        },
        onApiChange: () => {
          disableSubtitles();
        },
        onError: () => { stopLoopMonitor(); updatePlayUI(false); $("listenButtonText").textContent = "Tekrar dene"; },
        onStateChange: (event) => {
          if (event.data === YT.PlayerState.BUFFERING) { updatePlayUI(false); $("listenButtonText").textContent = "Yükleniyor…"; }
          disableSubtitles();
          if (sectionForPath(window.location.pathname) !== "learn" && event.data === YT.PlayerState.PLAYING) {
            try { player.pauseVideo(); } catch (e) {}
            stopLoopMonitor();
            updatePlayUI(false);
            return;
          }
          if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
            updatePlayUI(false);
            stopLoopMonitor();
          } else if (event.data === YT.PlayerState.PLAYING) {
            updatePlayUI(true);
            startLoopMonitor();
          }
        }
      },
    });
  };

  if (window.YT && window.YT.Player) {
    createPlayer();
  } else {
    window.onYouTubeIframeAPIReady = createPlayer;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
  }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
init()
  .catch((err) => {
    console.error(err);
    document.body.innerHTML = `<p style="padding:2rem;color:red">${err.message}</p>`;
  })
  .finally(() => setAppLoading(false));
