/**
 * Pure helpers for selecting and parsing native caption tracks exposed by the
 * current YouTube watch page. The background worker handles page access and
 * network requests; this file only validates and normalizes untrusted data.
 */
var YTD_YOUTUBE_TRANSCRIPT = (() => {
  const YOUTUBE_HOST_PATTERN = /(^|\.)youtube\.com$/i;

  function normalizeLanguageCode(value) {
    return String(value || "").trim().toLowerCase();
  }

  function captionTrackScore(track, preferredLanguage = "en") {
    const language = normalizeLanguageCode(track?.languageCode);
    const preferred = normalizeLanguageCode(preferredLanguage);
    let score = 0;

    if (language === preferred) score += 100;
    else if (language.startsWith(`${preferred}-`)) score += 90;
    else if (language.split("-")[0] === preferred.split("-")[0]) score += 80;

    // Prefer creator-provided captions over automatic speech recognition when
    // both are available in the same language.
    if (track?.kind !== "asr") score += 20;
    if (track?.isDefault) score += 5;
    return score;
  }

  function chooseCaptionTrack(tracks, preferredLanguage = "en") {
    if (!Array.isArray(tracks)) return null;
    const safeTracks = tracks.filter(
      (track) =>
        track &&
        typeof track.baseUrl === "string" &&
        track.baseUrl.trim() &&
        typeof track.languageCode === "string",
    );
    if (!safeTracks.length) return null;

    return safeTracks
      .map((track, index) => ({
        track,
        index,
        score: captionTrackScore(track, preferredLanguage),
      }))
      .sort((a, b) => b.score - a.score || a.index - b.index)[0].track;
  }

  function buildJson3CaptionUrl(baseUrl) {
    let url;
    try {
      url = new URL(String(baseUrl || ""));
    } catch {
      throw new Error("YouTube returned an invalid caption URL.");
    }

    if (
      url.protocol !== "https:" ||
      !YOUTUBE_HOST_PATTERN.test(url.hostname) ||
      url.pathname !== "/api/timedtext"
    ) {
      throw new Error("YouTube returned an unsupported caption URL.");
    }

    url.searchParams.set("fmt", "json3");
    url.searchParams.delete("tlang");
    return url.toString();
  }

  /**
   * Validates a timedtext request observed by Chrome while YouTube's own
   * player is loading captions. Some protected requests are deliberately not
   * retained in the page Performance API, so the background worker needs a
   * safe way to reuse the URL seen at the extension network layer.
   */
  function normalizeObservedCaptionUrl(
    value,
    expectedVideoId = "",
    expectedLanguage = "",
  ) {
    let url;
    try {
      url = new URL(String(value || ""));
    } catch {
      return "";
    }

    if (
      url.protocol !== "https:" ||
      !YOUTUBE_HOST_PATTERN.test(url.hostname) ||
      url.pathname !== "/api/timedtext"
    ) {
      return "";
    }

    const videoId = String(url.searchParams.get("v") || "").trim();
    if (videoId && expectedVideoId && videoId !== expectedVideoId) return "";

    const language = normalizeLanguageCode(url.searchParams.get("lang"));
    const expected = normalizeLanguageCode(expectedLanguage);
    if (
      language &&
      expected &&
      language.split("-")[0] !== expected.split("-")[0]
    ) {
      return "";
    }

    url.searchParams.delete("tlang");
    url.searchParams.set("fmt", "json3");
    return url.toString();
  }

  function normalizeCaptionText(value) {
    return String(value || "")
      .replace(/\u200b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function bytesToBase64(bytes, keepPadding = true, urlSafe = false) {
    let encoded;
    if (typeof btoa === "function") {
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      encoded = btoa(binary);
    } else if (typeof Buffer !== "undefined") {
      encoded = Buffer.from(bytes).toString("base64");
    } else {
      throw new Error("Base64 encoding is unavailable.");
    }
    if (urlSafe) encoded = encoded.replace(/\+/g, "-").replace(/\//g, "_");
    return keepPadding ? encoded : encoded.replace(/=+$/g, "");
  }

  /**
   * Builds the protobuf-shaped params accepted by YouTube's own
   * /youtubei/v1/get_transcript endpoint. It gives the extension a direct
   * fallback when /next stops exposing the transcript engagement panel even
   * though a native caption track still exists.
   */
  function buildDirectTranscriptParams(
    videoId,
    languageCode = "en",
    trackKind = "asr",
  ) {
    const safeVideoId = String(videoId || "").trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(safeVideoId)) {
      throw new Error("Invalid YouTube video ID for transcript lookup.");
    }

    const baseLanguage = normalizeLanguageCode(languageCode).split("-")[0];
    if (!/^[a-z]{2,3}$/.test(baseLanguage)) {
      throw new Error("Invalid transcript language code.");
    }

    // "asr" addresses an automatic-speech-recognition track. Creator-provided
    // captions are addressed by the same field left empty, so a hardcoded
    // "asr" silently fails on every manually subtitled video.
    const kind = String(trackKind || "") === "asr" ? "asr" : "";

    const encoder = new TextEncoder();
    const languageBytes = [...encoder.encode(baseLanguage)];
    const kindBytes = [...encoder.encode(kind)];
    const inner = [
      0x0a,
      kindBytes.length,
      ...kindBytes,
      0x12,
      languageBytes.length,
      ...languageBytes,
      0x1a,
      0x00,
    ];
    const encodedLanguage = encodeURIComponent(bytesToBase64(inner));
    const videoBytes = [...encoder.encode(safeVideoId)];
    const encodedLanguageBytes = [...encoder.encode(encodedLanguage)];
    const outer = [
      0x0a,
      videoBytes.length,
      ...videoBytes,
      0x12,
      encodedLanguageBytes.length,
      ...encodedLanguageBytes,
      0x18,
      0x01,
    ];
    return bytesToBase64(outer, false);
  }

  /**
   * The transcript panel is addressed by (track kind, language). Neither is
   * reliably known ahead of time: the caption track metadata may be missing,
   * and YouTube exposes automatic and creator-provided tracks through the same
   * endpoint. Return every plausible candidate, most likely first, so the
   * caller can try them in order instead of failing on one guess.
   */
  function buildDirectTranscriptParamVariants(
    videoId,
    languageCode = "en",
    trackKind = "",
  ) {
    const kinds = String(trackKind || "") === "asr" ? ["asr", ""] : ["", "asr"];
    const languages = [];
    for (const candidate of [languageCode, "en"]) {
      const base = normalizeLanguageCode(candidate).split("-")[0];
      if (/^[a-z]{2,3}$/.test(base) && !languages.includes(base)) {
        languages.push(base);
      }
    }

    const variants = [];
    for (const language of languages) {
      for (const kind of kinds) {
        try {
          const params = buildDirectTranscriptParams(videoId, language, kind);
          if (params && !variants.includes(params)) variants.push(params);
        } catch {
          // Skip an unusable combination rather than aborting the lookup.
        }
      }
    }
    return variants;
  }

  function parseJson3Transcript(payload, fallbackLanguage = null) {
    const events = Array.isArray(payload?.events) ? payload.events : [];
    const transcript = [];

    for (const event of events) {
      if (!Array.isArray(event?.segs)) continue;
      const text = normalizeCaptionText(
        event.segs.map((segment) => segment?.utf8 || "").join(""),
      );
      if (!text) continue;

      const start = Math.max(
        0,
        Math.floor((Number(event.tStartMs) || 0) / 1000),
      );
      const duration = Math.max(
        0,
        Math.floor((Number(event.dDurationMs) || 0) / 1000),
      );
      transcript.push({
        text,
        start,
        duration,
        language: fallbackLanguage || null,
      });
    }

    return transcript;
  }

  function textFromRuns(value) {
    if (typeof value?.simpleText === "string") return value.simpleText;
    if (!Array.isArray(value?.runs)) return "";
    return value.runs.map((run) => run?.text || "").join("");
  }

  /**
   * Parses the same structured response used by YouTube's built-in searchable
   * transcript panel. This endpoint is independent from the PoToken-protected
   * timedtext download and has had two renderer shapes in active clients.
   */
  function parseTranscriptPanelResponse(payload, fallbackLanguage = null) {
    const transcript = [];
    const seen = new Set();
    let visited = 0;

    const append = (textValue, startMsValue, durationMsValue) => {
      const text = normalizeCaptionText(textValue);
      if (!text) return;
      const startMs = Math.max(0, Number(startMsValue) || 0);
      const durationMs = Math.max(0, Number(durationMsValue) || 0);
      const key = `${startMs}:${durationMs}:${text}`;
      if (seen.has(key)) return;
      seen.add(key);
      transcript.push({
        text,
        start: startMs / 1000,
        duration: durationMs / 1000,
        language: fallbackLanguage || null,
      });
    };

    const walk = (node, depth = 0) => {
      if (
        !node ||
        typeof node !== "object" ||
        depth > 32 ||
        visited >= 250_000 ||
        transcript.length >= 50_000
      ) {
        return;
      }
      visited += 1;

      const segment = node.transcriptSegmentRenderer;
      if (segment && typeof segment === "object") {
        const startMs = Math.max(0, Number(segment.startMs) || 0);
        const endMs = Math.max(startMs, Number(segment.endMs) || startMs);
        append(textFromRuns(segment.snippet), startMs, endMs - startMs);
      }

      const cue = node.transcriptCueRenderer;
      if (cue && typeof cue === "object") {
        append(
          textFromRuns(cue.cue),
          cue.startOffsetMs,
          cue.durationMs,
        );
      }

      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }
      for (const value of Object.values(node)) walk(value, depth + 1);
    };

    walk(payload);

    return transcript
      .sort((a, b) => a.start - b.start)
      .slice(0, 50_000);
  }

  function parseJson3CaptionText(responseText) {
    const text = String(responseText || "").trim();
    if (!text) {
      const error = new Error(
        "YouTube returned an empty native subtitle response. Refresh the video page and try again.",
      );
      error.code = "EMPTY_CAPTION_RESPONSE";
      throw error;
    }

    try {
      const payload = JSON.parse(text);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("Caption payload is not an object.");
      }
      return payload;
    } catch (cause) {
      const error = new Error(
        "YouTube returned an unreadable native subtitle response. Refresh the video page and try again.",
      );
      error.code = "INVALID_CAPTION_RESPONSE";
      error.cause = cause;
      throw error;
    }
  }

  function formatTranscriptResult(transcript, language = null) {
    if (!Array.isArray(transcript) || transcript.length === 0) {
      return {
        success: false,
        error: "EMPTY_TRANSCRIPT",
        message: "YouTube returned an empty native subtitle track.",
      };
    }

    const plain = [];
    const timestamped = [];
    for (const entry of transcript) {
      plain.push(entry.text);
      const startSeconds = Math.max(0, Math.floor(Number(entry.start) || 0));
      const minutes = Math.floor(startSeconds / 60);
      const seconds = startSeconds % 60;
      timestamped.push(
        `[${minutes}:${String(seconds).padStart(2, "0")}] ${entry.text}`,
      );
    }

    return {
      success: true,
      transcript,
      transcriptText: plain.join(" ").trim(),
      transcriptTextTimestamped: timestamped.join("\n"),
      language,
    };
  }

  return {
    buildDirectTranscriptParams,
    buildDirectTranscriptParamVariants,
    buildJson3CaptionUrl,
    captionTrackScore,
    chooseCaptionTrack,
    formatTranscriptResult,
    normalizeCaptionText,
    normalizeObservedCaptionUrl,
    parseJson3CaptionText,
    parseJson3Transcript,
    parseTranscriptPanelResponse,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_YOUTUBE_TRANSCRIPT;
}
