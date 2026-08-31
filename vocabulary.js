/**
 * Shared word book.
 *
 * Learning points used to live inside one video's practice state, so a word
 * saved in one video was invisible in the next and disappeared once that
 * video aged out of the 50-video practice cache. This store keeps saved words,
 * chunks, and lines in one profile-wide list, with the source video and
 * sentence attached, and can hand that list to Anki or a spreadsheet.
 *
 * Storage only. No network access and no API keys are involved.
 */
var YTD_VOCABULARY = (() => {
  const STORAGE_KEY = "ytd_vocabulary_v1";
  const ENTRY_LIMIT = 5000;
  const KINDS = new Set(["word", "chunk", "quote", "line"]);

  function identity(kind, text) {
    return `${String(kind || "").trim().toLowerCase()}:${String(text || "")
      .trim()
      .toLowerCase()}`;
  }

  function clean(value, maxLength = 600) {
    return String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLength);
  }

  function normalizeEntry(input) {
    const text = clean(input?.text, 400);
    const kind = String(input?.kind || "").trim().toLowerCase();
    if (!text || !KINDS.has(kind)) return null;
    const timestamp = Number(input?.timestamp);
    return {
      id: typeof input?.id === "string" && input.id ? input.id : `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      text,
      meaning: clean(input?.meaning, 600),
      sentence: clean(input?.sentence, 1000),
      videoId: clean(input?.videoId, 32),
      videoTitle: clean(input?.videoTitle, 300),
      timestamp: Number.isFinite(timestamp) && timestamp > 0 ? Math.floor(timestamp) : 0,
      addedAt: Number(input?.addedAt) || Date.now(),
      seenCount: Math.max(1, Math.floor(Number(input?.seenCount) || 1)),
    };
  }

  function normalizeList(value) {
    if (!Array.isArray(value)) return [];
    const entries = [];
    const seen = new Set();
    for (const item of value) {
      const entry = normalizeEntry(item);
      if (!entry) continue;
      const key = identity(entry.kind, entry.text);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(entry);
    }
    return entries.slice(-ENTRY_LIMIT);
  }

  function safeVideoId(entry) {
    const id = String(entry?.videoId || "");
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : "";
  }

  function videoUrl(entry) {
    const id = safeVideoId(entry);
    if (!id) return "";
    const base = `https://www.youtube.com/watch?v=${id}`;
    return entry.timestamp > 0 ? `${base}&t=${entry.timestamp}s` : base;
  }

  function formatTimestamp(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  async function read(storage) {
    try {
      const stored = await storage.get(STORAGE_KEY);
      return normalizeList(stored?.[STORAGE_KEY]);
    } catch {
      return [];
    }
  }

  async function write(storage, entries) {
    const normalized = normalizeList(entries);
    await storage.set({ [STORAGE_KEY]: normalized });
    return normalized;
  }

  /**
   * Adds entries, keeping the first time a word was met. Meeting it again only
   * raises its count and fills in details the first save did not have.
   */
  async function add(storage, inputs) {
    const additions = (Array.isArray(inputs) ? inputs : [inputs])
      .map(normalizeEntry)
      .filter(Boolean);
    if (!additions.length) return read(storage);

    const existing = await read(storage);
    const byKey = new Map(
      existing.map((entry) => [identity(entry.kind, entry.text), entry]),
    );
    for (const entry of additions) {
      const key = identity(entry.kind, entry.text);
      const current = byKey.get(key);
      if (!current) {
        byKey.set(key, entry);
        continue;
      }
      current.seenCount += 1;
      current.meaning = current.meaning || entry.meaning;
      current.sentence = current.sentence || entry.sentence;
      current.videoTitle = current.videoTitle || entry.videoTitle;
    }
    return write(storage, [...byKey.values()]);
  }

  async function removeByIdentity(storage, kind, text) {
    const key = identity(kind, text);
    const existing = await read(storage);
    return write(
      storage,
      existing.filter((entry) => identity(entry.kind, entry.text) !== key),
    );
  }

  async function removeIds(storage, ids) {
    const doomed = new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean));
    if (!doomed.size) return read(storage);
    const existing = await read(storage);
    return write(
      storage,
      existing.filter((entry) => !doomed.has(entry.id)),
    );
  }

  async function clear(storage) {
    await storage.set({ [STORAGE_KEY]: [] });
    return [];
  }

  /**
   * RFC 4180 quoting, plus formula neutralization. A spreadsheet evaluates any
   * cell whose text starts with `=`, `+`, `-`, `@`, tab, or CR, so a hostile
   * video title or model reply could otherwise run HYPERLINK or DDE against the
   * sheet the learner opens. A leading apostrophe marks the cell as text and is
   * not displayed by Excel, LibreOffice, or Sheets.
   */
  function csvCell(value) {
    const text = String(value ?? "").replace(/\r?\n/g, " ");
    const inert = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${inert.replace(/"/g, '""')}"`;
  }

  /**
   * RFC 4180 CSV with a UTF-8 BOM, which is what Excel needs to read Chinese
   * meanings correctly.
   */
  function toCsv(entries) {
    const header = [
      "Text",
      "Type",
      "Meaning",
      "Sentence",
      "Video",
      "Timestamp",
      "URL",
      "Times seen",
      "Added",
    ];
    const rows = normalizeList(entries).map((entry) => [
      entry.text,
      entry.kind,
      entry.meaning,
      entry.sentence,
      entry.videoTitle,
      formatTimestamp(entry.timestamp),
      videoUrl(entry),
      entry.seenCount,
      new Date(entry.addedAt).toISOString().slice(0, 10),
    ]);
    return `﻿${[header, ...rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n")}\r\n`;
  }

  /**
   * Escape one value for a single Anki field. The deck is written with
   * `#html:true`, so Anki renders field text as HTML in a webview that runs
   * scripts. `<` and `>` therefore have to be escaped, or a video title chosen
   * by an uploader can inject markup and script into the learner's card. Tab
   * and newline are the TSV field and row separators, so they go too.
   *
   * Callers escape each value exactly once and then compose markup around the
   * result. Running this over already-composed markup would corrupt it.
   */
  function ankiCell(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/\t/g, " ")
      .replace(/\r?\n/g, "<br>");
  }

  /**
   * Tab-separated deck for Anki's file import: front, back, tags. The header
   * lines tell modern Anki the separator and that the back field is HTML.
   */
  function toAnkiTsv(entries) {
    const lines = ["#separator:tab", "#html:true", "#tags column:3"];
    for (const entry of normalizeList(entries)) {
      const url = videoUrl(entry);
      // Each value is escaped once, here, and the markup is composed around the
      // escaped text. The previous `.map(ankiCell)` over this composed array
      // escaped the wrappers a second time, turning `href="..."` into
      // `href=&quot;...&quot;` and breaking every timestamped link.
      const back = [
        ankiCell(entry.meaning),
        entry.sentence ? `<i>${ankiCell(entry.sentence)}</i>` : "",
        url
          ? `<a href="${ankiCell(url)}">${ankiCell(entry.videoTitle || "YouTube")} ${formatTimestamp(entry.timestamp)}</a>`
          : "",
      ]
        .filter(Boolean)
        .join("<br>");
      // `kind` is already constrained to KINDS and the id is pattern-checked,
      // so neither can introduce a tab and split the row.
      const videoId = safeVideoId(entry);
      const tags = ["youtube-digest", entry.kind]
        .concat(videoId ? [`video::${videoId}`] : [])
        .join(" ");
      lines.push([ankiCell(entry.text), back, tags].join("\t"));
    }
    return `${lines.join("\n")}\n`;
  }

  return {
    STORAGE_KEY,
    ENTRY_LIMIT,
    identity,
    normalizeEntry,
    normalizeList,
    videoUrl,
    formatTimestamp,
    read,
    write,
    add,
    removeByIdentity,
    removeIds,
    clear,
    toCsv,
    toAnkiTsv,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_VOCABULARY;
}
