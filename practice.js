/**
 * PRACTICE WORKSPACE
 *
 * Keeps shadowing recordings and learning history local. Only transcript text
 * is sent to the configured AI endpoint when study-point analysis runs.
 */
(function () {
  "use strict";

  const STORAGE_KEY = "ytd_practice_by_video_v1";
  // Hidden learning points are stored globally, not per video: a word you
  // already know is one you do not want to be shown in the next video either.
  const DISMISSED_KEY = "ytd_dismissed_study_items_v1";
  const DISMISSED_LIMIT = 500;
  const DB_NAME = "youtube_digest_practice";
  const DB_STORE = "recordings";
  // Sizes live in their own store so the quota can be enforced without
  // reading every audio blob back into memory.
  const DB_META_STORE = "recordingMeta";
  const DB_VERSION = 2;
  const RECORDING_LIMIT = 200;
  const RECORDING_BYTES_LIMIT = 100 * 1024 * 1024;
  const ATTEMPT_LIMIT = 100;
  const state = {
    videoId: "",
    target: null,
    loop: false,
    immersive: false,
    speed: 1,
    attempts: [],
    review: [],
    studyItems: [],
    dismissed: new Set(),
    insights: null,
    recorder: null,
    stream: null,
    chunks: [],
    recordingUrl: "",
    latestRecordingId: "",
    recordingStartedAt: 0,
    recognition: null,
    recognizedText: "",
    analysisLoading: false,
    overlayTranslationInFlight: new Set(),
    permissionWindowOpening: false,
  };

  const $ = (id) => document.getElementById(id);
  const t = (key, params) =>
    typeof globalThis.ytdTranslate === "function"
      ? globalThis.ytdTranslate(key, params)
      : "";
  const kindLabel = (kind) =>
    t(`kind${String(kind || "").charAt(0).toUpperCase()}${String(kind || "").slice(1)}`) ||
    kind;
  let activeStudyPopover = null;
  let studyPopoverController = null;

  function relay(payload) {
    return chrome.runtime.sendMessage({ action: "relayToContent", payload });
  }

  function getSegments() {
    return typeof getActiveTranscriptSegments === "function"
      ? getActiveTranscriptSegments()
      : [];
  }

  function rangeFor(segment, segments = getSegments()) {
    const index = Math.max(
      0,
      segments.findIndex((item) => item.id === segment?.id),
    );
    const start = Math.max(0, Number(segment?.start) || 0);
    const nextStart = Number(segments[index + 1]?.start);
    const videoEnd = Number(currentVideoDuration) || start + 8;
    const end = Number.isFinite(nextStart)
      ? Math.max(start + 0.8, nextStart)
      : Math.max(start + 0.8, Math.min(videoEnd, start + 8));
    return { start, end };
  }

  function formatTime(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}`;
  }

  function normalizeWords(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9']+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function editDistance(a, b) {
    const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      let diagonal = previous[0];
      previous[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const above = previous[j];
        previous[j] = Math.min(
          previous[j] + 1,
          previous[j - 1] + 1,
          diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
        diagonal = above;
      }
    }
    return previous[b.length];
  }

  function buildFeedback(targetText, recognizedText, duration, targetDuration, audioMetrics = {}) {
    const targetWords = normalizeWords(targetText);
    const heardWords = normalizeWords(recognizedText);
    const accuracy = heardWords.length
      ? Math.max(0, Math.round((1 - editDistance(targetWords, heardWords) / Math.max(1, targetWords.length)) * 100))
      : null;
    const paceRatio = targetDuration > 0 ? duration / targetDuration : 1;
    // Feedback is stored with each attempt, so it holds message keys rather
    // than finished prose: an attempt recorded in English still reads back in
    // Chinese after the interface language changes. The English text is kept
    // alongside for attempts saved by earlier versions and for the export.
    const paceKey =
      paceRatio > 1.25 ? "paceSlower" : paceRatio < 0.75 ? "paceFaster" : "paceClose";
    const adviceKeys = [
      accuracy === null
        ? "adviceNoRecognition"
        : accuracy >= 85
          ? "adviceStrong"
          : accuracy >= 65
            ? "adviceGood"
            : "adviceBreak",
    ];
    if (audioMetrics.voicedRatio < 0.35) adviceKeys.push("adviceQuiet");
    if (audioMetrics.clipped) adviceKeys.push("adviceClipped");
    const pace = t(paceKey);
    const advice = adviceKeys.map((key) => t(key)).join(" ");
    const heardSet = new Set(heardWords);
    const missedWords = accuracy === null
      ? []
      : [...new Set(targetWords.filter((word) => !heardSet.has(word)))].slice(0, 8);
    return { accuracy, pace, paceKey, paceRatio, advice, adviceKeys, recognizedText: recognizedText || "", missedWords, audioMetrics };
  }

  async function analyzeAudioBlob(blob) {
    try {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) return { voicedRatio: 1, clipped: false };
      const context = new AudioContextClass();
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      const samples = buffer.getChannelData(0);
      const frameSize = 2048;
      let voiced = 0;
      let frames = 0;
      let clippedSamples = 0;
      for (let offset = 0; offset < samples.length; offset += frameSize) {
        let sum = 0;
        const end = Math.min(samples.length, offset + frameSize);
        for (let index = offset; index < end; index += 1) {
          const value = samples[index];
          sum += value * value;
          if (Math.abs(value) >= 0.985) clippedSamples += 1;
        }
        if (Math.sqrt(sum / Math.max(1, end - offset)) >= 0.018) voiced += 1;
        frames += 1;
      }
      await context.close();
      return {
        voicedRatio: frames ? voiced / frames : 0,
        clipped: clippedSamples / Math.max(1, samples.length) > 0.003,
      };
    } catch {
      return { voicedRatio: 1, clipped: false };
    }
  }

  async function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
        if (db.objectStoreNames.contains(DB_META_STORE)) return;
        const meta = db.createObjectStore(DB_META_STORE);
        if (!event.oldVersion) return;
        // Recordings saved before the quota existed have no size on record.
        // Measure them once here so the first cleanup can see them; their id
        // already carries the timestamp they were saved at.
        const cursorRequest = request.transaction
          .objectStore(DB_STORE)
          .openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          meta.put(
            {
              size: Number(cursor.value?.size) || 0,
              savedAt: Number(String(cursor.key).split(":").pop()) || 0,
            },
            cursor.key,
          );
          cursor.continue();
        };
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function putRecording(id, blob) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction([DB_STORE, DB_META_STORE], "readwrite");
      transaction.objectStore(DB_STORE).put(blob, id);
      transaction
        .objectStore(DB_META_STORE)
        .put({ size: Number(blob?.size) || 0, savedAt: Date.now() }, id);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }

  async function deleteRecordings(ids) {
    const unique = [...new Set((ids || []).filter(Boolean))];
    if (!unique.length) return 0;
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction([DB_STORE, DB_META_STORE], "readwrite");
      const recordings = transaction.objectStore(DB_STORE);
      const meta = transaction.objectStore(DB_META_STORE);
      unique.forEach((id) => {
        recordings.delete(id);
        meta.delete(id);
      });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return unique.length;
  }

  async function listRecordingMeta() {
    const db = await openDb();
    const entries = await new Promise((resolve, reject) => {
      const items = [];
      const request = db
        .transaction(DB_META_STORE)
        .objectStore(DB_META_STORE)
        .openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(items);
          return;
        }
        items.push({
          id: cursor.key,
          size: Number(cursor.value?.size) || 0,
          savedAt: Number(cursor.value?.savedAt) || 0,
        });
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
    db.close();
    return entries;
  }

  /**
   * Audio is the only thing this extension writes that can grow without limit.
   * Keep the newest recordings within a fixed count and byte budget, dropping
   * the oldest first. Practice history and scores are never removed here.
   */
  async function enforceRecordingLimits(protectedIds = []) {
    try {
      const keep = new Set(protectedIds.filter(Boolean));
      const entries = (await listRecordingMeta()).sort(
        (a, b) => a.savedAt - b.savedAt,
      );
      let count = entries.length;
      let bytes = entries.reduce((sum, item) => sum + item.size, 0);
      const expired = [];
      for (const entry of entries) {
        if (count <= RECORDING_LIMIT && bytes <= RECORDING_BYTES_LIMIT) break;
        if (keep.has(entry.id)) continue;
        expired.push(entry.id);
        count -= 1;
        bytes -= entry.size;
      }
      if (expired.length) await deleteRecordings(expired);
      return expired.length;
    } catch {
      return 0;
    }
  }

  /**
   * Practice state is kept for the 50 most recent videos. Audio belonging to
   * videos that fell off that list has nothing left pointing at it, so sweep
   * it rather than leaving it on disk forever.
   */
  async function removeOrphanRecordings() {
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      const referenced = new Set(
        [state.latestRecordingId, ...state.attempts.map((item) => item.id)].filter(
          Boolean,
        ),
      );
      for (const video of Object.values(stored[STORAGE_KEY] || {})) {
        if (video?.latestRecordingId) referenced.add(video.latestRecordingId);
        for (const attempt of Array.isArray(video?.attempts) ? video.attempts : []) {
          if (attempt?.id) referenced.add(attempt.id);
        }
      }
      const orphans = (await listRecordingMeta())
        .map((entry) => entry.id)
        .filter((id) => !referenced.has(id));
      if (orphans.length) await deleteRecordings(orphans);
      return orphans.length;
    } catch {
      return 0;
    }
  }

  async function trimAttempts() {
    if (state.attempts.length <= ATTEMPT_LIMIT) return;
    const dropped = state.attempts.slice(0, state.attempts.length - ATTEMPT_LIMIT);
    state.attempts = state.attempts.slice(-ATTEMPT_LIMIT);
    // An attempt's id is also its recording id, so the audio goes with it.
    await deleteRecordings(
      dropped
        .map((item) => item.id)
        .filter((id) => id && id !== state.latestRecordingId),
    );
  }

  async function getRecording(id) {
    if (!id) return null;
    const db = await openDb();
    const value = await new Promise((resolve, reject) => {
      const request = db.transaction(DB_STORE).objectStore(DB_STORE).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return value;
  }

  function serializableState() {
    return {
      target: state.target,
      speed: state.speed,
      attempts: state.attempts.slice(-100),
      review: state.review.slice(-100),
      studyItems: state.studyItems.slice(-200),
      insights: state.insights,
      latestRecordingId: state.latestRecordingId,
      updatedAt: Date.now(),
    };
  }

  async function persist() {
    if (!state.videoId) return;
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const all = stored[STORAGE_KEY] || {};
    all[state.videoId] = serializableState();
    const trimmed = Object.fromEntries(
      Object.entries(all)
        .sort(([, a], [, b]) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 50),
    );
    await chrome.storage.local.set({ [STORAGE_KEY]: trimmed });
  }

  async function loadForVideo() {
    const nextVideoId = currentVideoId || "";
    if (!nextVideoId || nextVideoId === state.videoId) return;
    state.videoId = nextVideoId;
    state.loop = false;
    state.immersive = false;
    state.overlayTranslationInFlight.clear();
    state.recordingUrl && URL.revokeObjectURL(state.recordingUrl);
    state.recordingUrl = "";
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const saved = stored[STORAGE_KEY]?.[nextVideoId] || {};
    state.target = saved.target || null;
    state.speed = Number(saved.speed) || 1;
    state.attempts = Array.isArray(saved.attempts) ? saved.attempts : [];
    state.review = Array.isArray(saved.review) ? saved.review : [];
    state.studyItems = Array.isArray(saved.studyItems) ? saved.studyItems : [];
    state.insights = saved.insights || null;
    state.latestRecordingId = saved.latestRecordingId || "";
    const blob = await getRecording(state.latestRecordingId).catch(() => null);
    if (blob) state.recordingUrl = URL.createObjectURL(blob);
  }

  function targetTranslation(target) {
    if (!target) return "";
    return transcriptParagraphCache.get(`${currentVideoId}:zh:semantic:${target.id}`) || "";
  }

  function renderFeedback(attempt) {
    const element = $("practiceFeedback");
    if (!element) return;
    if (!attempt) {
      element.hidden = true;
      element.textContent = "";
      return;
    }
    element.hidden = false;
    element.innerHTML = "";
    if (attempt.feedback.accuracy !== null) {
      const score = document.createElement("div");
      score.className = "practice-feedback-score";
      score.textContent = `${attempt.feedback.accuracy}%`;
      element.appendChild(score);
    }
    const detail = document.createElement("p");
    const paceText = attempt.feedback.paceKey
      ? t(attempt.feedback.paceKey)
      : attempt.feedback.pace;
    const adviceText = Array.isArray(attempt.feedback.adviceKeys)
      ? attempt.feedback.adviceKeys.map((key) => t(key)).join(" ")
      : attempt.feedback.advice;
    detail.textContent = t("pace", { pace: paceText, advice: adviceText });
    element.appendChild(detail);
    if (attempt.feedback.recognizedText) {
      const recognized = document.createElement("p");
      recognized.textContent = t("recognized", { text: attempt.feedback.recognizedText });
      element.appendChild(recognized);
    }
    if (attempt.feedback.missedWords?.length) {
      const missed = document.createElement("p");
      missed.textContent = t("checkWords", { words: attempt.feedback.missedWords.join(", ") });
      element.appendChild(missed);
    }
  }

  function recommendation() {
    if (!state.attempts.length && !state.review.length) return t("recommendStart");
    const recent = state.attempts.slice(-5);
    const scored = recent.filter((item) => item.feedback?.accuracy !== null);
    const average = scored.length ? Math.round(scored.reduce((sum, item) => sum + item.feedback.accuracy, 0) / scored.length) : null;
    if (average !== null && average < 65) return t("recommendSlow");
    if (average !== null && average >= 85) return t("recommendFast");
    if (state.review.length) return t("recommendReview", { count: Math.min(3, state.review.length) });
    return t("recommendRepeat");
  }

  function renderReview() {
    const attempts = state.attempts;
    const scored = attempts.filter((item) => item.feedback?.accuracy !== null);
    const average = scored.length ? Math.round(scored.reduce((sum, item) => sum + item.feedback.accuracy, 0) / scored.length) : "—";
    const reviewable = keepVisible([...state.review, ...state.studyItems]);
    $("practiceStats").innerHTML = `
      <div class="practice-stat"><strong>${attempts.length}</strong><span>${t("statAttempts")}</span></div>
      <div class="practice-stat"><strong>${average}${average === "—" ? "" : "%"}</strong><span>${t("statAvgMatch")}</span></div>
      <div class="practice-stat"><strong>${reviewable.length}</strong><span>${t("statToReview")}</span></div>`;
    $("practiceRecommendation").textContent = recommendation();
    const list = $("practiceReviewList");
    list.innerHTML = "";
    reviewable.slice(-8).reverse().forEach((item) => {
      const row = document.createElement("div");
      row.className = "practice-review-item";
      row.textContent = `${kindLabel(item.kind)}: ${item.text}`;
      const play = document.createElement("button");
      play.type = "button";
      play.textContent = t("practiceThisLine");
      play.addEventListener("click", () => selectByTimestamp(item.timestamp, item.text));
      row.appendChild(play);
      list.appendChild(row);
    });
  }

  function renderInsights() {
    const host = $("practiceInsights");
    if (!host) return;
    host.innerHTML = "";
    const groups = [
      ["words", t("insightWords"), "word"],
      ["chunks", t("insightChunks"), "chunk"],
      ["quotes", t("insightQuotes"), "quote"],
    ];
    if (!state.insights) return;
    groups.forEach(([key, label, kind]) => {
      const items = keepVisible(state.insights[key], kind);
      if (!items.length) return;
      const section = document.createElement("div");
      section.className = "practice-insight-group";
      const heading = document.createElement("h4");
      heading.textContent = label;
      const chips = document.createElement("div");
      chips.className = "practice-chips";
      items.forEach((item) => {
        const saved = state.studyItems.some(
          (entry) => entry.kind === kind && entry.text === item.text,
        );
        const chip = document.createElement("span");
        chip.className = saved ? "practice-chip saved" : "practice-chip";
        chip.title = [item.meaning, item.reason].filter(Boolean).join(" — ");

        // Clicking the text adds the item to the review list, and clicking it
        // again takes it back out. Before, a saved chip was simply inert.
        const label = document.createElement("button");
        label.type = "button";
        label.className = "practice-chip-text";
        label.textContent = item.text;
        label.setAttribute("aria-pressed", String(saved));
        label.title = saved ? t("removeFromReviewList") : t("addToReviewList");
        label.addEventListener("click", async () => {
          if (saved) await removeStudyItem(kind, item.text);
          else {
            await saveStudyItem(
              kind,
              item.text,
              Number(item.start) || 0,
              item.meaning || item.reason || "",
            );
          }
          renderInsights();
        });

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "practice-chip-remove";
        remove.textContent = "\u00d7";
        remove.setAttribute("aria-label", t("hideItem", { text: item.text }));
        remove.title = t("hideItemTitle");
        remove.addEventListener("click", (event) => {
          event.stopPropagation();
          void dismissStudyItem(kind, item.text);
        });

        chip.append(label, remove);
        chips.appendChild(chip);
      });
      section.append(heading, chips);
      host.appendChild(section);
    });

    // Hiding is permanent and global, so it always needs a visible way back.
    if (state.dismissed.size) {
      const footer = document.createElement("p");
      footer.className = "practice-insight-hidden";
      footer.textContent = t("hiddenCount", { count: state.dismissed.size });
      const restore = document.createElement("button");
      restore.type = "button";
      restore.textContent = t("showAllAgain");
      restore.addEventListener("click", () => void restoreDismissed());
      footer.appendChild(restore);
      host.appendChild(footer);
    }

    highlightTranscriptInsights();
  }

  function render() {
    const hasTarget = Boolean(state.target);
    $("practiceEmpty").hidden = hasTarget;
    $("practiceWorkspace").hidden = !hasTarget;
    if (!hasTarget) return;
    $("practiceTargetText").textContent = state.target.text;
    $("practiceTargetTranslation").textContent = targetTranslation(state.target);
    $("practiceTargetTranslation").hidden = !targetTranslation(state.target);
    const segments = getSegments();
    const targetIndex = segments.findIndex((segment) => segment.id === state.target.id);
    $("practicePreviousLine").disabled = targetIndex <= 0;
    $("practiceNextLine").disabled = targetIndex < 0 || targetIndex >= segments.length - 1;
    $("practiceLinePosition").textContent = targetIndex >= 0
      ? `${targetIndex + 1} / ${segments.length}`
      : t("selectedLine");
    $("practiceSpeedSelect").value = String(state.speed);
    $("practiceLoopToggle").textContent = state.loop
      ? t("repeatOn")
      : t("repeatOff");
    $("practiceLoopToggle").setAttribute("aria-pressed", String(state.loop));
    $("practiceImmersiveToggle").setAttribute("aria-pressed", String(state.immersive));
    $("practiceImmersiveToggle").textContent = state.immersive
      ? t("hideSubtitles")
      : t("showSubtitles");
    $("practiceImmersiveHint").textContent = state.immersive
      ? t("subtitlesOnHint")
      : t("subtitlesOffHint");
    $("practicePlayRecording").disabled = !state.recordingUrl;
    $("practiceRetryBtn").disabled = !state.recordingUrl;
    $("practiceAttemptBadge").textContent = t("attemptCount", { count: state.attempts.length });
    renderFeedback(state.attempts.at(-1));
    renderInsights();
    renderReview();
  }

  async function selectTarget(segment, segments = getSegments()) {
    if (!segment?.text) return;
    await loadForVideo();
    const range = rangeFor(segment, segments);
    state.target = { id: segment.id || `manual-${Math.round(range.start * 1000)}`, text: segment.text, ...range };
    await persist();
    render();
    switchTab("practice");
  }

  function selectByTimestamp(timestamp, fallbackText = "") {
    const segments = getSegments();
    const time = Number(timestamp) || 0;
    const segment = segments.find((item, index) => time >= item.start && time < (segments[index + 1]?.start ?? Infinity)) || segments.find((item) => item.text === fallbackText) || segments[0];
    if (segment) void selectTarget(segment, segments);
  }

  function decorateTranscriptRow(row, segment, segments) {
    if (!row || row.querySelector(".transcript-practice-btn")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "transcript-practice-btn";
    button.textContent = t("practiceThisLine");
    button.title = t("practiceThisLineTitle");
    ["mousedown", "mouseup", "click"].forEach((eventName) => button.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (eventName === "click") void selectTarget(segment, segments);
    }));
    row.appendChild(button);
    if (
      (state.insights || state.studyItems.length) &&
      state.videoId === currentVideoId
    ) {
      requestAnimationFrame(highlightTranscriptInsights);
    }
  }

  async function updateLoop(play = false) {
    if (!state.target) return;
    await relay({
      action: "setPracticePlayback",
      start: state.target.start,
      end: state.target.end,
      loop: state.loop,
      playbackRate: state.speed,
      play,
    });
    await persist();
  }

  async function navigateLine(offset) {
    const segments = getSegments();
    const index = segments.findIndex((segment) => segment.id === state.target?.id);
    const next = segments[index + offset];
    if (!next) return;
    const wasLooping = state.loop;
    await selectTarget(next, segments);
    if (wasLooping) await updateLoop(true);
  }

  function startRecognition() {
    if (!$("practiceSpeechRecognitionOptIn")?.checked) return;
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      state.recognizedText = Array.from(event.results).map((result) => result[0]?.transcript || "").join(" ").trim();
    };
    recognition.onerror = () => {};
    try { recognition.start(); state.recognition = recognition; } catch {}
  }

  function microphoneErrorMessage(error) {
    const name = String(error?.name || "");
    const message = String(error?.message || "");
    if (name === "NotFoundError") {
      return "No microphone was found. Connect or enable an input device, then try again.";
    }
    if (name === "NotReadableError") {
      return "The microphone is busy or unavailable. Close other recording apps, then try again.";
    }
    if (name === "NotAllowedError" || /permission/i.test(message)) {
      return "Microphone access is not granted. Use the access window, then try again.";
    }
    return `Microphone unavailable: ${message || name || "Unknown error"}`;
  }

  async function microphonePermissionState() {
    try {
      const result = await navigator.permissions.query({ name: "microphone" });
      return result.state;
    } catch {
      return "unknown";
    }
  }

  async function openMicrophonePermissionWindow() {
    if (state.permissionWindowOpening) return;
    state.permissionWindowOpening = true;
    $("practiceMicrophoneHelp").hidden = true;
    $("practiceStatus").textContent =
      "Complete microphone access in the small Chrome window that just opened.";
    try {
      await chrome.windows.create({
        url: chrome.runtime.getURL("microphone.html"),
        type: "normal",
        width: 460,
        height: 420,
        focused: true,
      });
    } catch (error) {
      $("practiceStatus").textContent = t("microphoneFailed", { message: error.message });
      $("practiceMicrophoneHelp").hidden = false;
    } finally {
      state.permissionWindowOpening = false;
    }
  }

  async function ensureMicrophonePermission() {
    const permissionState = await microphonePermissionState();
    if (permissionState === "granted") return true;
    await openMicrophonePermissionWindow();
    return false;
  }

  async function startRecording({ permissionAlreadyGranted = false } = {}) {
    if (!state.target || state.recorder?.state === "recording") return;
    if (!permissionAlreadyGranted && !(await ensureMicrophonePermission())) {
      return;
    }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      state.chunks = [];
      state.recognizedText = "";
      const recorder = new MediaRecorder(state.stream);
      state.recorder = recorder;
      state.recordingStartedAt = performance.now();
      recorder.ondataavailable = (event) => event.data.size && state.chunks.push(event.data);
      recorder.onstop = finishRecording;
      recorder.start();
      startRecognition();
      $("practiceRecordBtn").textContent = t("stop");
      $("practiceRecordBtn").classList.add("recording");
      $("practiceMicrophoneHelp").hidden = true;
      $("practiceStatus").textContent = $("practiceSpeechRecognitionOptIn")?.checked
        ? "Recording… Chrome speech recognition is also active for the optional word match."
        : "Recording locally… Read the line aloud, then stop.";
    } catch (error) {
      $("practiceStatus").textContent = microphoneErrorMessage(error);
      $("practiceMicrophoneHelp").hidden = false;
    }
  }

  function stopRecording() {
    if (state.recorder?.state === "recording") state.recorder.stop();
    try { state.recognition?.stop(); } catch {}
    state.stream?.getTracks().forEach((track) => track.stop());
  }

  async function finishRecording() {
    const duration = Math.max(0.1, (performance.now() - state.recordingStartedAt) / 1000);
    const blob = new Blob(state.chunks, { type: state.recorder?.mimeType || "audio/webm" });
    const id = `${state.videoId}:${Date.now()}`;
    await putRecording(id, blob);
    if (state.recordingUrl) URL.revokeObjectURL(state.recordingUrl);
    state.recordingUrl = URL.createObjectURL(blob);
    state.latestRecordingId = id;
    const audioMetrics = await analyzeAudioBlob(blob);
    const feedback = buildFeedback(state.target.text, state.recognizedText, duration, state.target.end - state.target.start, audioMetrics);
    state.attempts.push({ id, timestamp: Date.now(), text: state.target.text, start: state.target.start, duration, feedback });
    await trimAttempts();
    $("practiceRecordBtn").textContent = t("record");
    $("practiceRecordBtn").classList.remove("recording");
    $("practiceStatus").textContent = t("recordingSaved");
    await persist();
    await enforceRecordingLimits([id]);
    render();
  }

  // The sentence a word was met in is the most useful part of a flashcard, so
  // it is captured at save time rather than reconstructed later.
  function sourceSentenceFor(text, timestamp) {
    const segments = getSegments();
    const needle = String(text || "").trim().toLowerCase();
    const containing = segments.find((segment) =>
      String(segment?.text || "").toLowerCase().includes(needle),
    );
    if (containing) return containing.text;
    const time = Number(timestamp) || 0;
    const atTime = segments.find(
      (segment, index) =>
        time >= segment.start && time < (segments[index + 1]?.start ?? Infinity),
    );
    return atTime?.text || "";
  }

  async function addToWordBook(kind, text, timestamp, meaning) {
    if (typeof YTD_VOCABULARY === "undefined") return;
    try {
      await YTD_VOCABULARY.add(chrome.storage.local, {
        kind,
        text,
        meaning,
        sentence: sourceSentenceFor(text, timestamp),
        videoId: currentVideoId || state.videoId,
        videoTitle: currentVideoTitle,
        timestamp,
      });
    } catch (error) {
      console.warn("[youtube-digest-reactor] Could not save to the word book:", error);
    }
  }

  async function saveStudyItem(kind, text, timestamp = 0, note = "") {
    await loadForVideo();
    if (!text || state.studyItems.some((item) => item.kind === kind && item.text.toLowerCase() === text.toLowerCase())) return;
    state.studyItems.push({ id: `${kind}-${Date.now()}`, kind, text, timestamp, note, addedAt: Date.now() });
    await persist();
    await addToWordBook(kind, text, timestamp, note);
    renderReview();
    highlightTranscriptInsights();
  }

  // Identity is (kind, lowercased text) so the same word hidden once stays
  // hidden across videos and across re-runs of the analysis.
  function dismissKey(kind, text) {
    return `${kind}:${String(text || "").trim().toLowerCase()}`;
  }

  function isDismissed(kind, text) {
    return state.dismissed.has(dismissKey(kind, text));
  }

  function keepVisible(items, kind) {
    return (Array.isArray(items) ? items : []).filter(
      (item) => !isDismissed(kind ?? item?.kind, item?.text),
    );
  }

  async function loadDismissed() {
    try {
      const stored = await chrome.storage.local.get(DISMISSED_KEY);
      const saved = stored?.[DISMISSED_KEY];
      state.dismissed = new Set(
        Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : [],
      );
    } catch {
      state.dismissed = new Set();
    }
  }

  async function persistDismissed() {
    const keys = [...state.dismissed].slice(-DISMISSED_LIMIT);
    state.dismissed = new Set(keys);
    await chrome.storage.local.set({ [DISMISSED_KEY]: keys });
  }

  async function removeStudyItem(kind, text) {
    const key = dismissKey(kind, text);
    const before = state.studyItems.length;
    state.studyItems = state.studyItems.filter(
      (item) => dismissKey(item.kind, item.text) !== key,
    );
    if (state.studyItems.length === before) return;
    await persist();
    renderReview();
    highlightTranscriptInsights();
  }

  async function dismissStudyItem(kind, text) {
    const key = dismissKey(kind, text);
    if (key.endsWith(":")) return;
    state.dismissed.add(key);
    // Hiding an item also drops it from this video's saved lists, so it cannot
    // reappear through the review list or the exported document.
    const before = state.studyItems.length + state.review.length;
    state.studyItems = state.studyItems.filter(
      (item) => dismissKey(item.kind, item.text) !== key,
    );
    state.review = state.review.filter(
      (item) => dismissKey(item.kind, item.text) !== key,
    );
    await persistDismissed();
    if (state.studyItems.length + state.review.length !== before) await persist();
    if (typeof YTD_VOCABULARY !== "undefined") {
      // Hidden means "I do not need this", so it leaves the word book as well.
      await YTD_VOCABULARY.removeByIdentity(chrome.storage.local, kind, text).catch(
        () => {},
      );
    }
    renderInsights();
    renderReview();
    highlightTranscriptInsights();
  }

  async function restoreDismissed() {
    if (!state.dismissed.size) return;
    state.dismissed = new Set();
    await persistDismissed();
    renderInsights();
    renderReview();
    highlightTranscriptInsights();
  }

  function cleanInsights(value, segments) {
    const sourceById = new Map(segments.map((segment) => [segment.id, segment]));
    const validate = (items, kind) => (Array.isArray(items) ? items : []).filter((item) => {
      const segment = sourceById.get(item?.segmentId);
      return segment && typeof item.text === "string" && segment.text.toLowerCase().includes(item.text.trim().toLowerCase());
    }).slice(0, kind === "words" ? 18 : 12).map((item) => ({
      text: item.text.trim(),
      segmentId: item.segmentId,
      start: sourceById.get(item.segmentId).start,
      meaning: String(item.meaning || "").trim(),
      reason: String(item.reason || "").trim(),
    }));
    return { words: validate(value?.words, "words"), chunks: validate(value?.chunks, "chunks"), quotes: validate(value?.quotes, "quotes") };
  }

  async function analyzeStudyPoints(automatic = false) {
    if (state.analysisLoading || state.insights) return;
    const segments = getSegments();
    if (!segments.length) return;
    state.analysisLoading = true;
    $("practiceAnalyzeBtn").disabled = true;
    $("practiceAnalysisStatus").textContent = automatic ? t("analysisFinding") : t("analysisRunning");
    try {
      const studySegments = segments.length <= 120
        ? segments
        : Array.from({ length: 120 }, (_, index) =>
            segments[Math.min(segments.length - 1, Math.floor((index * segments.length) / 120))],
          );
      const result = await chrome.runtime.sendMessage({
        action: "analyzeStudyContent",
        videoTitle: currentVideoTitle,
        segments: studySegments.map(({ id, start, text }) => ({ id, start, text })),
      });
      if (!result?.success) throw new Error(result?.error || "Analysis failed");
      state.insights = cleanInsights(result.insights, segments);
      $("practiceAnalysisStatus").textContent = t("analysisDone");
      await persist();
      renderInsights();
    } catch (error) {
      $("practiceAnalysisStatus").textContent = error.message.includes("configured")
        ? t("analysisNeedsKey")
        : t("analysisFailed", { message: error.message });
    } finally {
      state.analysisLoading = false;
      $("practiceAnalyzeBtn").disabled = false;
    }
  }

  function closeStudyActionPopover() {
    studyPopoverController?.abort();
    studyPopoverController = null;
    activeStudyPopover?.remove();
    activeStudyPopover = null;
  }

  function showStudyActionPopover(anchor, item, kind) {
    closeStudyActionPopover();
    const popover = document.createElement("div");
    popover.className = "study-action-popover";
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", `${kind} actions for ${item.text}`);
    const label = document.createElement("div");
    label.className = "study-action-label";
    label.textContent = `${kind}: ${item.text}`;
    const buttons = document.createElement("div");
    buttons.className = "study-action-buttons";
    const explain = document.createElement("button");
    explain.type = "button";
    explain.textContent = `Explain ${kind}`;
    explain.addEventListener("click", () => {
      closeStudyActionPopover();
      const rowText = anchor.closest(".transcript-entry")?.textContent || "";
      void globalThis.showLearningExplanation?.(
        item.text,
        kind,
        rowText,
        Number(item.start ?? item.timestamp) || 0,
      );
    });
    const practice = document.createElement("button");
    practice.type = "button";
    practice.textContent = "Practice line";
    practice.addEventListener("click", () => {
      closeStudyActionPopover();
      selectByTimestamp(Number(item.start ?? item.timestamp) || 0, item.text);
    });
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "Add to review";
    save.addEventListener("click", async () => {
      save.disabled = true;
      await saveStudyItem(
        kind,
        item.text,
        Number(item.start ?? item.timestamp) || 0,
        item.meaning || item.reason || "",
      );
      save.textContent = "Added";
    });
    buttons.append(explain, practice, save);
    popover.append(label, buttons);
    document.body.appendChild(popover);
    activeStudyPopover = popover;

    const rect = anchor.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    const left = Math.min(
      window.innerWidth - popoverRect.width - 12,
      Math.max(12, rect.left),
    );
    const fitsBelow = rect.bottom + popoverRect.height + 8 < window.innerHeight;
    popover.style.left = `${left}px`;
    popover.style.top = `${fitsBelow ? rect.bottom + 6 : Math.max(12, rect.top - popoverRect.height - 6)}px`;

    studyPopoverController = new AbortController();
    document.addEventListener(
      "mousedown",
      (event) => {
        if (!popover.contains(event.target) && event.target !== anchor) {
          closeStudyActionPopover();
        }
      },
      { signal: studyPopoverController.signal },
    );
  }

  function markPhrase(container, item, kind) {
    const phrase = item?.text || "";
    if (!container || !phrase) return;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest("mark, button, .transcript-time") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const needle = phrase.toLowerCase();
    for (const node of nodes) {
      const index = node.nodeValue.toLowerCase().indexOf(needle);
      if (index < 0) continue;
      const before = node.nodeValue.slice(0, index);
      const match = node.nodeValue.slice(index, index + phrase.length);
      const after = node.nodeValue.slice(index + phrase.length);
      const fragment = document.createDocumentFragment();
      fragment.append(before);
      const mark = document.createElement("mark");
      mark.className = "study-highlight";
      mark.dataset.studyKind = kind;
      mark.textContent = match;
      if (kind === "word" || kind === "chunk") {
        mark.tabIndex = 0;
        mark.setAttribute("role", "button");
        mark.setAttribute("aria-label", `Open ${kind} options for ${match}`);
        mark.title = `Open ${kind} explanation options`;
        mark.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          showStudyActionPopover(mark, item, kind);
        });
        mark.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          showStudyActionPopover(mark, item, kind);
        });
      }
      fragment.append(mark, after);
      node.replaceWith(fragment);
      break;
    }
  }

  function highlightTranscriptInsights() {
    if (state.videoId !== currentVideoId) return;
    document.querySelectorAll("#transcriptList .study-highlight").forEach((mark) => mark.replaceWith(document.createTextNode(mark.textContent || "")));
    const groups = [
      ["chunks", "chunk"],
      ["words", "word"],
      ["quotes", "quote"],
    ];
    groups.forEach(([key, kind]) => {
      const manual = keepVisible(
        state.studyItems.filter((item) => item.kind === kind),
        kind,
      ).map((item) => ({ ...item, start: item.timestamp }));
      const automatic = keepVisible(state.insights?.[key], kind);
      const seen = new Set();
      [...automatic, ...manual].forEach((item) => {
        const identity = `${kind}:${item.text.toLowerCase()}:${Number(item.start) || 0}`;
        if (seen.has(identity)) return;
        seen.add(identity);
        const row = item.segmentId
          ? document.querySelector(
              `#transcriptList .transcript-entry[data-segment-id="${CSS.escape(item.segmentId)}"]`,
            )
          : null;
        const targetRow = row || Array.from(
          document.querySelectorAll("#transcriptList .transcript-entry"),
        ).find(
          (candidate) =>
            Math.abs(Number(candidate.dataset.seconds) - Number(item.start)) < 0.2,
        );
        markPhrase(
          targetRow?.querySelector(
            ".transcript-text, .transcript-original, .transcript-copy",
          ),
          item,
          kind,
        );
      });
    });
  }

  function translationsForOverlay() {
    return Object.fromEntries(getSegments().map((segment) => [segment.id, transcriptParagraphCache.get(`${currentVideoId}:zh:semantic:${segment.id}`) || ""]));
  }

  function immersivePayload() {
    return {
      action: "setImmersiveSubtitles",
      enabled: true,
      mode: currentTranscriptMode,
      videoId: currentVideoId,
      segments: getSegments(),
      translations: translationsForOverlay(),
    };
  }

  async function syncImmersive() {
    if (!state.immersive) return;
    await relay(immersivePayload());
  }

  async function preloadOverlayTranslations(segmentId) {
    if (currentTranscriptMode === "original") return;
    const segments = getSegments();
    const startIndex = segments.findIndex((item) => item.id === segmentId);
    if (startIndex < 0) return;
    const videoId = currentVideoId;
    const candidates = segments
      .slice(startIndex, startIndex + 15)
      .filter(
        (segment) =>
          !transcriptParagraphCache.has(
            `${videoId}:zh:semantic:${segment.id}`,
          ) && !state.overlayTranslationInFlight.has(segment.id),
      );
    if (!candidates.length) {
      await syncImmersive();
      return;
    }

    candidates.forEach((segment) =>
      state.overlayTranslationInFlight.add(segment.id),
    );
    try {
      for (
        let offset = 0;
        offset < candidates.length;
        offset += TRANSLATION_BATCH_SIZE
      ) {
        if (videoId !== currentVideoId || currentTranscriptMode === "original")
          break;
        const batch = candidates.slice(offset, offset + TRANSLATION_BATCH_SIZE);
        try {
          const result = await sendTranslationMessage({
            action: "translateContent",
            content: {
              segments: batch.map(({ id, text }) => ({ id, text })),
            },
            contentType: "transcriptBatch",
            targetLanguage: "zh",
            videoTitle: currentVideoTitle,
          });
          if (result?.success && videoId === currentVideoId) {
            const translatedById = new Map(
              (result.translatedContent?.segments || [])
                .filter(
                  (item) =>
                    typeof item?.id === "string" &&
                    typeof item?.text === "string" &&
                    item.text.trim(),
                )
                .map((item) => [item.id, item.text.trim()]),
            );
            batch.forEach((segment) => {
              const translated = translatedById.get(segment.id);
              if (translated) {
                transcriptParagraphCache.set(
                  `${videoId}:zh:semantic:${segment.id}`,
                  translated,
                );
              }
            });
            await syncImmersive();
          }
        } catch (error) {
          console.warn(
            "[youtube-digest-reactor] Immersive translation preload unavailable:",
            error,
          );
        } finally {
          batch.forEach((segment) =>
            state.overlayTranslationInFlight.delete(segment.id),
          );
        }
      }
      if (typeof updateCache === "function") await updateCache();
    } finally {
      candidates.forEach((segment) =>
        state.overlayTranslationInFlight.delete(segment.id),
      );
    }
  }

  function markdown() {
    const lines = [`# ${currentVideoTitle || "YouTube Study Notes"}`, "", `- Channel: ${currentChannelName || "Unknown"}`, `- Video: ${currentVideoUrl || ""}`, `- Practice attempts: ${state.attempts.length}`, "", "## Personalized review", "", recommendation(), ""];
    const groups = [["words", "Vocabulary", "word"], ["chunks", "Chunks & collocations", "chunk"], ["quotes", "Key lines", "quote"]];
    groups.forEach(([key, title, kind]) => {
      const items = keepVisible(
        [...(state.insights?.[key] || []), ...state.studyItems.filter((item) => item.kind === kind)],
        kind,
      );
      lines.push(`## ${title}`, "");
      if (!items.length) lines.push("_None saved yet._", "");
      else items.forEach((item) => lines.push(`- **${item.text}**${item.meaning || item.note ? ` — ${item.meaning || item.note}` : ""} (${formatTime(item.start ?? item.timestamp)})`));
      lines.push("");
    });
    lines.push("## Shadowing practice", "");
    state.attempts.forEach((item, index) => lines.push(`${index + 1}. ${item.text} — ${item.feedback.accuracy === null ? "voice comparison" : `${item.feedback.accuracy}% word match`}; ${item.feedback.pace}.${item.feedback.missedWords?.length ? ` Check: ${item.feedback.missedWords.join(", ")}.` : ""}`));
    return lines.join("\n");
  }

  function exportMarkdown() {
    const blob = new Blob([markdown()], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${(currentVideoTitle || "youtube-study").replace(/[\\/:*?\"<>|]+/g, "-").slice(0, 80)}-study.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onTabOpened() {
    await loadDismissed();
    await loadForVideo();
    void removeOrphanRecordings().then(() => enforceRecordingLimits());
    render();
    if (!state.insights) void analyzeStudyPoints(true);
  }

  function setup() {
    // Transcript highlights can be drawn before the Practice tab is opened.
    void loadDismissed().then(() => {
      if (state.insights || state.studyItems.length) highlightTranscriptInsights();
    });
    $("practicePickCurrentBtn")?.addEventListener("click", async () => {
      const result = await relay({ action: "getCurrentTime" });
      if (result?.success) selectByTimestamp(result.response?.currentTime || 0);
    });
    $("practicePlayOriginal")?.addEventListener("click", () => updateLoop(true));
    $("practiceLoopToggle")?.addEventListener("click", () => { state.loop = !state.loop; render(); void updateLoop(state.loop); });
    $("practiceSpeedSelect")?.addEventListener("change", (event) => {
      state.speed = Number(event.target.value) || 1;
      void updateLoop(false);
    });
    $("practicePreviousLine")?.addEventListener("click", () => navigateLine(-1));
    $("practiceNextLine")?.addEventListener("click", () => navigateLine(1));
    $("practiceRecordBtn")?.addEventListener("click", () => state.recorder?.state === "recording" ? stopRecording() : startRecording());
    $("practiceRetryBtn")?.addEventListener("click", () => startRecording());
    $("practiceMicrophoneHelp")?.addEventListener(
      "click",
      openMicrophonePermissionWindow,
    );
    $("practicePlayRecording")?.addEventListener("click", () => state.recordingUrl && new Audio(state.recordingUrl).play());
    $("practiceAddReview")?.addEventListener("click", async () => {
      if (!state.target || state.review.some((item) => item.text === state.target.text)) return;
      state.review.push({ id: `line-${Date.now()}`, kind: "line", text: state.target.text, timestamp: state.target.start, addedAt: Date.now() });
      await persist();
      await addToWordBook("line", state.target.text, state.target.start, "");
      renderReview(); $("practiceAddReview").textContent = t("added"); setTimeout(() => { $("practiceAddReview").textContent = t("addToReview"); }, 1200);
    });
    $("practiceAnalyzeBtn")?.addEventListener("click", () => { state.insights = null; void analyzeStudyPoints(false); });
    $("practiceWordBookBtn")?.addEventListener("click", () => {
      void chrome.runtime.sendMessage({ action: "openOptions" });
    });
    $("practiceExportMdBtn")?.addEventListener("click", exportMarkdown);
    $("practiceImmersiveToggle")?.addEventListener("click", async () => {
      state.immersive = !state.immersive; render();
      await relay(state.immersive ? immersivePayload() : { action: "setImmersiveSubtitles", enabled: false });
    });
  }

  document.addEventListener("DOMContentLoaded", setup);
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "practiceSubtitleSelected") {
      selectByTimestamp(message.start, message.text);
      return false;
    }
    if (message.action === "immersiveModeChanged" && DISPLAY_LANGUAGE_MODES.has(message.mode)) {
      void handleDisplayLanguageModeChange(message.mode).then(syncImmersive);
    }
    if (message.action === "immersiveSegmentChanged") {
      void preloadOverlayTranslations(message.segmentId);
    }
    if (message.action === "digestShowImmersiveRequested") {
      void (async () => {
        await loadForVideo();
        if (!currentVideoId || !getSegments().length) return;
        state.immersive = true;
        render();
        await relay(immersivePayload());
      })();
    }
    if (message.action === "microphonePermissionGranted") {
      $("practiceStatus").textContent =
        "Microphone access granted. Starting recording…";
      $("practiceMicrophoneHelp").hidden = true;
      void startRecording({ permissionAlreadyGranted: true });
    }
    return false;
  });

  globalThis.YTDPractice = {
    refreshLanguage: () => {
      if (!state.videoId) return;
      render();
    },
    decorateTranscriptRow,
    onTabOpened,
    saveStudyItem,
    syncImmersive,
    refreshHighlights: highlightTranscriptInsights,
    selectByTimestamp,
    testing: {
      rangeFor,
      normalizeWords,
      editDistance,
      buildFeedback,
      cleanInsights,
      state: () => state,
      markdown,
      putRecording,
      getRecording,
      listRecordingMeta,
      deleteRecordings,
      enforceRecordingLimits,
      removeOrphanRecordings,
      trimAttempts,
      finishRecording,
      addToWordBook,
      sourceSentenceFor,
      renderInsights,
      dismissStudyItem,
      restoreDismissed,
      isDismissed,
    },
  };
})();
