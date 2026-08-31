/**
 * BACKGROUND SERVICE WORKER
 *
 * This is the "brain" of the extension. It runs in the background and handles:
 * 1. Opening the side panel when the user clicks the extension icon
 * 2. Reading native caption tracks from the active YouTube page
 * 3. Calling the configured AI provider to analyze the transcript
 * 4. Sending results back to the side panel
 *
 * Think of it like a backend server — it does the heavy lifting
 * so the UI (side panel) can stay fast and responsive.
 */

// Import safe defaults and validation helpers. Secret keys live in
// chrome.storage.local and are never part of the extension source.
importScripts("settings.js", "youtube-transcript.js");

const DEBUG = false;
const AI_PROVIDER_IDLE_TIMEOUT_MS = 50_000;
const AI_PROVIDER_HARD_TIMEOUT_MS = 120_000;
const AI_PROVIDER_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const YOUTUBE_CAPTION_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const YOUTUBE_REQUEST_TIMEOUT_MS = 8_000;
const YOUTUBE_CAPTION_OBSERVATION_TTL_MS = 60_000;
const YOUTUBE_CAPTION_OBSERVATION_LIMIT = 30;
const IMMERSIVE_POSITION_STORAGE_KEY = "ytd_immersive_positions";
const IMMERSIVE_POSITION_LIMIT = 80;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// YouTube increasingly protects native caption downloads with a short-lived
// Proof-of-Origin token. The page Performance API does not consistently retain
// those player requests, but Chrome's read-only webRequest observer still sees
// their final URL. Keep only a short, in-memory, per-tab window and never store
// it in chrome.storage.
const observedYouTubeCaptionRequests = new Map();

function rememberObservedCaptionRequest(details) {
  if (!Number.isInteger(details?.tabId) || details.tabId < 0) return;
  const normalized = YTD_YOUTUBE_TRANSCRIPT.normalizeObservedCaptionUrl(
    details.url,
  );
  if (!normalized) return;

  const now = Date.now();
  const recent = (observedYouTubeCaptionRequests.get(details.tabId) || [])
    .filter((item) => now - item.observedAt <= YOUTUBE_CAPTION_OBSERVATION_TTL_MS)
    .filter((item) => item.url !== normalized);
  recent.push({ url: normalized, observedAt: now });
  observedYouTubeCaptionRequests.set(
    details.tabId,
    recent.slice(-YOUTUBE_CAPTION_OBSERVATION_LIMIT),
  );
}

if (chrome.webRequest?.onBeforeRequest) {
  chrome.webRequest.onBeforeRequest.addListener(
    rememberObservedCaptionRequest,
    { urls: ["https://*.youtube.com/api/timedtext*"] },
  );
}

// Prevent the YouTube content script from reading API keys or cached data.
// Side panel, options, and service-worker contexts remain trusted.
chrome.storage.local
  .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .catch((error) =>
    console.warn("[youtube-digest-reactor] Could not restrict storage access:", error),
  );

async function getSettings() {
  const stored = await chrome.storage.local.get(YTD_SETTINGS.STORAGE_KEY);
  const savedSettings = stored[YTD_SETTINGS.STORAGE_KEY];
  const migration =
    typeof YTD_SETTINGS.migrateLegacySettings === "function"
      ? YTD_SETTINGS.migrateLegacySettings(savedSettings)
      : {
          settings: YTD_SETTINGS.normalize(savedSettings),
          migrated: false,
        };
  if (migration.migrated) {
    await chrome.storage.local.set({
      [YTD_SETTINGS.STORAGE_KEY]: migration.settings,
    });
  }
  return migration.settings;
}

// Remove retired provider credentials as soon as the worker starts, including
// for users who only use the key-free transcript features after upgrading.
void getSettings().catch((error) =>
  console.warn("[youtube-digest-reactor] Settings migration failed:", error),
);

function normalizeImmersivePosition(position) {
  const x = Number(position?.x);
  const y = Number(position?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  };
}

function normalizeImmersiveSize(size) {
  const width = Number(size?.width);
  const height = Number(size?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return {
    width: Math.min(0.98, Math.max(0.18, width)),
    height: Math.min(0.95, Math.max(0.1, height)),
  };
}

function isValidImmersiveVideoId(videoId) {
  return (
    typeof videoId === "string" &&
    /^[A-Za-z0-9_-]{6,32}$/.test(videoId)
  );
}

async function getImmersivePosition(videoId) {
  if (!isValidImmersiveVideoId(videoId)) return { position: null };
  const stored = await chrome.storage.local.get(IMMERSIVE_POSITION_STORAGE_KEY);
  const positions = stored[IMMERSIVE_POSITION_STORAGE_KEY] || {};
  return {
    position: normalizeImmersivePosition(positions[videoId]?.position),
    size: normalizeImmersiveSize(positions[videoId]?.size),
  };
}

async function saveImmersivePosition(videoId, position, size) {
  const normalized = normalizeImmersivePosition(position);
  const normalizedSize = normalizeImmersiveSize(size);
  if (!isValidImmersiveVideoId(videoId) || !normalized) {
    throw new Error("Invalid subtitle position.");
  }
  const stored = await chrome.storage.local.get(IMMERSIVE_POSITION_STORAGE_KEY);
  const positions = stored[IMMERSIVE_POSITION_STORAGE_KEY] || {};
  positions[videoId] = {
    position: normalized,
    size: normalizedSize,
    updatedAt: Date.now(),
  };

  const prunedEntries = Object.entries(positions)
    .sort(([, left], [, right]) => Number(right?.updatedAt || 0) - Number(left?.updatedAt || 0))
    .slice(0, IMMERSIVE_POSITION_LIMIT);
  await chrome.storage.local.set({
    [IMMERSIVE_POSITION_STORAGE_KEY]: Object.fromEntries(prunedEntries),
  });
  return { success: true, position: normalized, size: normalizedSize };
}

const promptFileCache = new Map();

async function loadPromptSection(fileName, heading, variables = {}) {
  let markdown = promptFileCache.get(fileName);
  if (!markdown) {
    const response = await fetch(chrome.runtime.getURL(`prompts/${fileName}`));
    if (!response.ok) {
      throw new Error(`Could not load prompt file: ${fileName}`);
    }
    markdown = await response.text();
    promptFileCache.set(fileName, markdown);
  }

  const marker = `## ${heading}`;
  const markerIndex = markdown.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(`Prompt section not found: ${fileName}#${heading}`);
  }
  const sectionStart = markerIndex + marker.length;
  const nextSection = markdown.indexOf("\n## ", sectionStart);
  const section = markdown.slice(
    sectionStart,
    nextSection === -1 ? markdown.length : nextSection,
  );
  const fenceMatch = section.match(/```(?:[A-Za-z0-9_-]+)?\n([\s\S]*?)\n```/);
  if (!fenceMatch) {
    throw new Error(`Prompt section not found: ${fileName}#${heading}`);
  }

  let prompt = fenceMatch[1];
  for (const [key, value] of Object.entries(variables)) {
    prompt = prompt.split(`{${key}}`).join(String(value ?? ""));
  }
  return prompt;
}

// Fields below are provider extensions rather than core OpenAI chat params.
// A provider that does not know one usually rejects the whole request with a
// 400, so a single retry without them is worth more than a capability table
// that has to track every gateway.
const AI_OPTIONAL_FIELD_REJECTION =
  /thinking|response_format|json[_ ]?(mode|object)|unsupported|unrecognized|unknown (field|parameter)|invalid[_ ]?parameter|not support|\u4e0d\u652f\u6301/i;

async function ensureProviderHostPermission(settings, providerLabel) {
  const origin = YTD_SETTINGS.originPattern(settings.aiBaseUrl);
  if (!origin) {
    const error = new Error(
      `${providerLabel}: the configured Base URL is not a valid https endpoint. Open youtube-digest-reactor Settings.`,
    );
    error.code = "BAD_AI_BASE_URL";
    throw error;
  }
  // Preset endpoints other than Ark are granted from the settings page. A user
  // can revoke them later from chrome://extensions, so verify before fetching
  // rather than surfacing an opaque network failure.
  let granted = true;
  try {
    granted = await chrome.permissions.contains({ origins: [origin] });
  } catch (_error) {
    granted = true;
  }
  if (!granted) {
    const error = new Error(
      `${providerLabel}: youtube-digest-reactor is not allowed to reach ${origin}. Open Settings and save again to grant access.`,
    );
    error.code = "NO_HOST_PERMISSION";
    throw error;
  }
}

async function requestAiCompletion({
  messages,
  maxTokens,
  temperature,
  responseFormat,
  overrideSettings,
}) {
  // overrideSettings lets the settings page validate values that are not saved
  // yet without touching the stored configuration.
  const settings = overrideSettings
    ? YTD_SETTINGS.normalize(overrideSettings)
    : await getSettings();
  const provider = YTD_SETTINGS.getProvider(settings.provider);
  const providerLabel = provider.label;
  if (!settings.aiApiKey) {
    const error = new Error(
      `${providerLabel} API key not configured. Open youtube-digest-reactor Settings.`,
    );
    error.code = "NO_AI_KEY";
    throw error;
  }
  await ensureProviderHostPermission(settings, providerLabel);

  const body = {
    model: settings.aiModel,
    max_tokens: maxTokens,
    messages,
  };
  if (typeof temperature === "number") body.temperature = temperature;
  if (responseFormat && provider.jsonMode) {
    body.response_format = responseFormat;
  }
  if (provider.disableThinking) {
    // Product features need bounded, predictable latency rather than reasoning traces.
    body.thinking = { type: "disabled" };
  }

  const controller = new AbortController();
  let timeoutKind = "";
  let idleTimeoutId;
  let hardTimeoutId;
  const abortForTimeout = (kind) => {
    if (controller.signal.aborted) return;
    timeoutKind = kind;
    controller.abort();
  };
  const resetIdleTimeout = () => {
    clearTimeout(idleTimeoutId);
    idleTimeoutId = setTimeout(
      () => abortForTimeout("idle"),
      AI_PROVIDER_IDLE_TIMEOUT_MS,
    );
  };

  hardTimeoutId = setTimeout(
    () => abortForTimeout("hard"),
    AI_PROVIDER_HARD_TIMEOUT_MS,
  );
  resetIdleTimeout();
  const endpoint = YTD_SETTINGS.chatCompletionsUrl(settings);
  const send = (payload) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.aiApiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

  try {
    let response = await send(body);
    // Receiving headers proves the provider is still making progress. Ark
    // may then send blank-line body chunks while a non-streaming request queues.
    resetIdleTimeout();
    let data = await readBoundedAiResponse(response, resetIdleTimeout, providerLabel);

    const hadOptionalFields = Boolean(body.thinking || body.response_format);
    if (!response.ok && response.status === 400 && hadOptionalFields) {
      const message = String(
        data?.error?.message || data?.message || "",
      );
      if (AI_OPTIONAL_FIELD_REJECTION.test(message)) {
        // The endpoint speaks OpenAI chat but not these extensions. Drop them
        // and retry once; parseLooseJson() recovers structure when the model
        // can no longer be pinned to JSON mode.
        const { thinking: _thinking, response_format: _format, ...core } = body;
        resetIdleTimeout();
        response = await send(core);
        resetIdleTimeout();
        data = await readBoundedAiResponse(
          response,
          resetIdleTimeout,
          providerLabel,
        );
      }
    }

    if (!response.ok) {
      const errorData = data && typeof data === "object" ? data : {};
      const error = new Error(
        errorData.error?.message ||
          errorData.message ||
          `${providerLabel} error: ${response.status}`,
      );
      error.status = response.status;
      throw error;
    }

    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      const error = new Error(
        data?.error?.message || `${providerLabel} returned an empty response.`,
      );
      error.code = "EMPTY_AI_RESPONSE";
      throw error;
    }

    return { text, settings };
  } catch (error) {
    if (timeoutKind === "idle") {
      const timeoutError = new Error(
        `${providerLabel} request was inactive for 50 seconds. Please Retry.`,
      );
      timeoutError.code = "AI_IDLE_TIMEOUT";
      throw timeoutError;
    }
    if (timeoutKind === "hard") {
      const timeoutError = new Error(
        `${providerLabel} request exceeded the 120-second limit. Please Retry.`,
      );
      timeoutError.code = "AI_HARD_TIMEOUT";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(idleTimeoutId);
    clearTimeout(hardTimeoutId);
  }
}

/**
 * Sends the smallest possible completion so the settings page can confirm the
 * endpoint, key, and model all work together before the user relies on them.
 */
async function handleTestAiConnection(candidateSettings) {
  try {
    const { text } = await requestAiCompletion({
      messages: [{ role: "user", content: "ping" }],
      maxTokens: 16,
      overrideSettings: candidateSettings,
    });
    return { success: true, sample: text.trim().slice(0, 80) };
  } catch (error) {
    return {
      success: false,
      error: error.message,
      code: error.code || "",
      status: error.status || 0,
    };
  }
}

/**
 * A user-supplied Base URL can point at something that is not an
 * OpenAI-compatible API at all, in which case the body is an HTML error page
 * rather than JSON. Surface that as a readable message instead of letting a
 * raw JSON.parse SyntaxError escape.
 */
function parseAiResponseBody(responseText, response, providerLabel) {
  const trimmed = String(responseText || "").trimStart();
  try {
    return JSON.parse(trimmed);
  } catch (_error) {
    const snippet = trimmed.replace(/\s+/g, " ").slice(0, 160);
    return {
      error: {
        message: response?.ok
          ? `${providerLabel} returned a non-JSON response. Check that the Base URL points at an OpenAI-compatible API. ${snippet}`
          : `${providerLabel} error ${response?.status ?? "?"}: ${snippet || "empty response body"}`,
      },
    };
  }
}

async function readBoundedAiResponse(response, onActivity, providerLabel = "The AI provider") {
  const reader = response.body?.getReader?.();
  if (reader) {
    const decoder = new TextDecoder();
    let responseText = "";
    let responseBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      // Every received chunk is activity, including Ark's blank lines.
      onActivity();
      const byteLength = value?.byteLength ?? 0;
      responseBytes += byteLength;
      if (responseBytes > AI_PROVIDER_MAX_RESPONSE_BYTES) {
        await reader.cancel?.().catch(() => {});
        const error = new Error(
          `${providerLabel} response exceeded the 2 MiB limit.`,
        );
        error.code = "AI_RESPONSE_TOO_LARGE";
        throw error;
      }
      responseText += decoder.decode(value, { stream: true });
    }
    responseText += decoder.decode();
    return parseAiResponseBody(responseText, response, providerLabel);
  }

  // Some fetch implementations do not expose a readable stream. Preserve a
  // bounded body read for that case.
  if (typeof response.text === "function") {
    const responseText = await response.text();
    onActivity();
    const byteLength = new TextEncoder().encode(responseText).byteLength;
    if (byteLength > AI_PROVIDER_MAX_RESPONSE_BYTES) {
      const error = new Error(
        `${providerLabel} response exceeded the 2 MiB limit.`,
      );
      error.code = "AI_RESPONSE_TOO_LARGE";
      throw error;
    }
    return parseAiResponseBody(responseText, response, providerLabel);
  }

  // Legacy/test fetch shims may expose only json(). The hard and idle timers
  // still bound this fallback even though chunk-level activity is unavailable.
  const data = await response.json();
  onActivity();
  return data;
}

// ============================================================
// SIDE PANEL SETUP
// ============================================================

/**
 * When the user clicks the extension icon, open the side panel.
 * Chrome's Side Panel API lets us show a persistent panel alongside the page.
 */
chrome.action.onClicked.addListener((tab) => {
  if (!(tab.url || "").startsWith("https://www.youtube.com")) {
    void updatePanelForTab(tab.id, tab.url, tab.windowId);
    return;
  }

  // Re-enable + open without awaiting — preserves user gesture context
  chrome.sidePanel.setOptions({
    tabId: tab.id,
    path: "sidepanel.html",
    enabled: true,
  });
  chrome.sidePanel.open({ tabId: tab.id });
});

/**
 * Allow the side panel to open on any page, but it's designed for YouTube.
 */
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.runtime.openOptionsPage();
});

/**
 * Keep the side panel scoped to YouTube tabs only.
 *
 * Chrome side panels are "global" by default: once opened, the panel follows
 * you to every tab. To make youtube-digest-reactor behave like a YouTube-only tool, we
 * enable the panel on YouTube tabs and disable it everywhere else. Disabling
 * on a tab makes Chrome hide/close the panel for that tab, so it never lingers
 * on a new tab or some other website.
 *
 * We have to react to BOTH things that can change "what tab you're looking at":
 *   - onUpdated: the current tab navigates to a new URL
 *   - onActivated: you switch to (or open) a different tab
 * The original code only handled onUpdated, which is why the panel stayed
 * visible when switching to an already-loaded non-YouTube tab.
 */
async function closePanelForTab(tabId, windowId) {
  // Chrome 141 added an explicit close API. On older supported versions,
  // disabling the tab-specific panel below remains the compatibility path.
  if (typeof chrome.sidePanel.close !== "function") return;

  try {
    // This closes the tab-specific panel used by youtube-digest-reactor.
    await chrome.sidePanel.close({ tabId });
    return;
  } catch (error) {
    // Chrome 145+ rejects tabId when the visible instance is global. Close
    // that instance by window instead.
  }

  if (Number.isInteger(windowId)) {
    await chrome.sidePanel.close({ windowId }).catch(() => {});
  }
}

async function updatePanelForTab(tabId, url, windowId) {
  const isYouTube = (url || "").startsWith("https://www.youtube.com");
  if (!isYouTube) {
    // Close the visible instance first. Then disable this tab so Chrome cannot
    // reopen the global default panel as navigation settles.
    await closePanelForTab(tabId, windowId);
    await chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
    return;
  }

  // setOptions can reject if the tab just closed. Ignore that harmlessly.
  await chrome.sidePanel
    .setOptions({ tabId, path: "sidepanel.html", enabled: true })
    .catch(() => {});
}

/**
 * Gets the best URL from a tab update that can change panel availability.
 * Chrome can apply tab-specific side-panel state before a navigation commits,
 * then reset it during the commit. Handling loading and complete gives the
 * first non-YouTube navigation a reliable second reconciliation.
 */
function getNavigationUrl(changeInfo, tab) {
  if (changeInfo.url) return changeInfo.url;
  if (changeInfo.status !== "loading" && changeInfo.status !== "complete") {
    return "";
  }
  return tab.pendingUrl || tab.url || "";
}

// A tab started or completed navigation. Reconcile at both stages because
// Chrome can replace per-tab side-panel options while the page commits.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = getNavigationUrl(changeInfo, tab);
  if (!url) return; // Ignore title and favicon-only updates.
  void updatePanelForTab(tabId, url, tab.windowId);
});

// The user switched to a different tab (or opened a new one).
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    void updatePanelForTab(tabId, tab.url || tab.pendingUrl, windowId);
  } catch (e) {
    // Tab vanished before we could read it — nothing to do.
  }
});

// ============================================================
// MESSAGE HANDLING
// ============================================================

/**
 * Listen for messages from the side panel and content script.
 * This is like a switchboard — different "actions" trigger different handlers.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // We need to return true to indicate we'll respond asynchronously
  if (message.action === "getImmersivePosition") {
    getImmersivePosition(message.videoId)
      .then(sendResponse)
      .catch((error) => sendResponse({ position: null, error: error.message }));
    return true;
  }

  if (message.action === "saveImmersivePosition") {
    saveImmersivePosition(message.videoId, message.position, message.size)
      .then(sendResponse)
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.action === "fetchTranscript") {
    handleFetchTranscript(message.videoId, message.tabId)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true; // Keep the message channel open for async response
  }

  if (message.action === "analyzeTranscript") {
    // Pass video duration to help the AI validate timestamps
    handleAnalyzeTranscript(
      message.transcriptText,
      message.videoTitle,
      message.channelName,
      message.videoDescription,
      message.videoDuration,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === "analyzeStudyContent") {
    handleAnalyzeStudyContent(message.segments, message.videoTitle)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "explainSelection") {
    // Explain selected text using the configured AI provider.
    handleExplainSelection(
      message.selectedText,
      message.transcriptContext,
      message.videoTitle,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === "explainLearningItem") {
    handleExplainLearningItem(
      message.selectedText,
      message.itemType,
      message.transcriptContext,
      message.videoTitle,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "saveNote") {
    // Save a note at the current timestamp, or save exact selected transcript
    // text when the side panel supplies it.
    handleSaveNote(
      message.videoId,
      message.timestamp,
      message.videoTitle,
      message.channelName,
      message.selectedText,
      sender.tab?.id || message.tabId,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getNotes") {
    // Get all saved notes
    handleGetNotes(message.videoId)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "deleteNote") {
    // Delete a specific note
    handleDeleteNote(message.noteId)
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "getVideoInfo") {
    handleGetVideoInfo(message.tabId)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  // Translation: send content to the configured AI provider.
  if (message.action === "translateContent") {
    handleTranslateContent(
      message.content,
      message.contentType,
      message.targetLanguage,
      message.videoTitle,
    )
      .then(sendResponse)
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === "checkConfig") {
    getSettings()
      .then((settings) =>
        sendResponse({
          hasAiKey: !!settings.aiApiKey,
        }),
      )
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }

  if (message.action === "testAiConnection") {
    // Validates values the settings page has not saved yet.
    handleTestAiConnection(message.settings)
      .then(sendResponse)
      .catch((error) =>
        sendResponse({ success: false, error: error.message }),
      );
    return true;
  }

  if (message.action === "openOptions") {
    chrome.runtime.openOptionsPage();
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "openSidePanel") {
    const tabId = sender.tab?.id;
    debugLog("[youtube-digest-reactor BG] openSidePanel requested from tab:", tabId);

    // Re-enable the panel (it may have been disabled by auto-close) and open it.
    // IMPORTANT: we call setOptions + open synchronously (no await between them)
    // to preserve the user gesture context. Chrome requires sidePanel.open()
    // to be called within a user gesture — awaiting anything first can expire it.
    if (tabId) {
      chrome.sidePanel.setOptions({
        tabId,
        path: "sidepanel.html",
        enabled: true,
      });
      chrome.sidePanel
        .open({ tabId })
        .then(() => {
          // Broadcast to side panel to start digest (in case it's already open)
          setTimeout(() => {
            chrome.runtime
              .sendMessage({ action: "startDigestFromButton" })
              .catch(() => {});
          }, 300);
        })
        .catch((err) => {
          console.error("[youtube-digest-reactor BG] openSidePanel error:", err);
        });
    } else {
      // Fallback: find the active tab
      chrome.tabs
        .query({ active: true, lastFocusedWindow: true })
        .then((tabs) => {
          if (tabs[0]) {
            chrome.sidePanel.setOptions({
              tabId: tabs[0].id,
              path: "sidepanel.html",
              enabled: true,
            });
            chrome.sidePanel.open({ tabId: tabs[0].id }).catch((err) => {
              console.error(
                "[youtube-digest-reactor BG] openSidePanel fallback error:",
                err,
              );
            });
          }
        });
    }

    sendResponse({ success: true });
    return false;
  }

  // Relay messages from side panel to content script
  if (message.action === "relayToContent") {
    debugLog("[youtube-digest-reactor BG] Relay request:", message.payload?.action);
    (async () => {
      try {
        // Query specifically for YouTube tabs to avoid side panel context issues
        // Try multiple query strategies to find the right tab
        let tabs = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        debugLog(
          "[youtube-digest-reactor BG] Active tab in last focused window:",
          tabs.length,
          tabs[0]?.url,
        );

        // If no YouTube tab found, try broader query
        if (!tabs[0] || !tabs[0].url?.includes("youtube.com")) {
          tabs = await chrome.tabs.query({
            url: "https://www.youtube.com/*",
            active: true,
          });
          debugLog("[youtube-digest-reactor BG] Active YouTube tabs:", tabs.length);
        }

        // Still nothing? Try any YouTube tab
        if (!tabs[0]) {
          tabs = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
          debugLog("[youtube-digest-reactor BG] Any YouTube tabs:", tabs.length);
        }

        if (tabs[0]) {
          debugLog(
            "[youtube-digest-reactor BG] Sending to tab:",
            tabs[0].id,
            "URL:",
            tabs[0].url,
          );
          let response = await chrome.tabs.sendMessage(
            tabs[0].id,
            message.payload,
          );

          // For getVideoInfo, PREFER YouTube's own player data over the
          // DOM scrape. The player's videoDetails is canonical: its `author`
          // is always THIS video's channel and its `shortDescription` is the
          // full text. The DOM scrape is unreliable — e.g. on a playlist page
          // it grabbed the playlist owner's name ("Zara Zhang") instead of the
          // real channel ("Replit and Stripe"), and its description is
          // truncated while the box is collapsed. We fall back to the DOM
          // only for fields the player didn't provide.
          if (message.payload?.action === "getVideoInfo") {
            const playerInfo = await getPlayerVideoDetails(tabs[0].id);
            if (playerInfo) {
              response = {
                title: playerInfo.title || response?.title || "",
                channelName:
                  playerInfo.channelName || response?.channelName || "",
                duration: playerInfo.duration || response?.duration || 0,
                description:
                  playerInfo.description || response?.description || "",
              };
            }
          }

          debugLog("[youtube-digest-reactor BG] Got response from content:", response);
          sendResponse({ success: true, response });
        } else {
          debugLog("[youtube-digest-reactor BG] No YouTube tab found");
          sendResponse({ success: false, error: "No YouTube tab found" });
        }
      } catch (err) {
        console.error("[youtube-digest-reactor BG] Relay error:", err.message);
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // Keep channel open for async response
  }
});

/**
 * Reads the current video's full details straight from YouTube's player.
 *
 * Content scripts live in an isolated world and can't touch the page's own
 * JavaScript. But with the "scripting" permission we can run a tiny function
 * in the page's MAIN world, where YouTube's player object lives. Its
 * getPlayerResponse() carries videoDetails with the FULL description —
 * unlike the DOM, which truncates it until the user clicks "...more".
 *
 * Returns null on any failure so callers can fall back to DOM scraping.
 */
async function getPlayerVideoDetails(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: () => {
        try {
          const player = document.getElementById("movie_player");
          const details = player?.getPlayerResponse?.()?.videoDetails;
          if (!details) return null;
          return {
            title: details.title || "",
            channelName: details.author || "",
            description: details.shortDescription || "",
            duration: Number(details.lengthSeconds) || 0,
          };
        } catch (e) {
          return null;
        }
      },
    });
    return results?.[0]?.result || null;
  } catch (e) {
    console.warn("[youtube-digest-reactor BG] Player details unavailable:", e.message);
    return null;
  }
}

// ============================================================
// NATIVE YOUTUBE TRANSCRIPT FETCHING
// ============================================================

/**
 * Returns a YouTube watch tab that is showing the requested video. A preferred
 * tab ID keeps multi-window use deterministic; the fallbacks cover notes saved
 * from the side panel after Chrome has restarted its background worker.
 */
async function findWatchTab(videoId, preferredTabId) {
  const matchesVideo = (tab) => {
    try {
      const url = new URL(tab?.url || tab?.pendingUrl || "");
      return (
        url.hostname === "www.youtube.com" &&
        url.pathname === "/watch" &&
        url.searchParams.get("v") === videoId
      );
    } catch {
      return false;
    }
  };

  if (Number.isInteger(preferredTabId)) {
    const preferred = await chrome.tabs.get(preferredTabId).catch(() => null);
    if (matchesVideo(preferred)) return preferred;
  }

  const activeTabs = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  const activeMatch = activeTabs.find(matchesVideo);
  if (activeMatch) return activeMatch;

  const youtubeTabs = await chrome.tabs.query({
    url: "https://www.youtube.com/watch*",
  });
  return youtubeTabs.find(matchesVideo) || null;
}

/**
 * Reads caption-track metadata from YouTube's own player response in the page's
 * MAIN world. This is intentionally read-only and returns only serializable,
 * bounded fields needed to retrieve one native track.
 */
async function readCaptionTracksFromPage(tabId, videoId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    args: [videoId],
    func: async (expectedVideoId) => {
      const sleep = (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds));

      let confirmedVideoId = "";

      for (let attempt = 0; attempt < 12; attempt += 1) {
        let response = null;
        try {
          const player = document.getElementById("movie_player");
          response =
            (typeof player?.getPlayerResponse === "function"
              ? player.getPlayerResponse()
              : null) || window.ytInitialPlayerResponse || null;
        } catch {
          response = window.ytInitialPlayerResponse || null;
        }

        const actualVideoId = response?.videoDetails?.videoId || "";
        const tracks =
          response?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        // Remember that the page really is on the requested video even when it
        // exposes no caption tracks, so the caller can report "no captions"
        // instead of the misleading "the video changed" error.
        if (actualVideoId === expectedVideoId) confirmedVideoId = actualVideoId;
        if (actualVideoId === expectedVideoId && Array.isArray(tracks)) {
          return {
            videoId: actualVideoId,
            tracks: tracks.slice(0, 100).map((track) => ({
              baseUrl:
                typeof track?.baseUrl === "string" ? track.baseUrl : "",
              languageCode:
                typeof track?.languageCode === "string"
                  ? track.languageCode
                  : "",
              name:
                track?.name?.simpleText ||
                (Array.isArray(track?.name?.runs)
                  ? track.name.runs.map((run) => run?.text || "").join("")
                  : ""),
              kind: typeof track?.kind === "string" ? track.kind : "",
              vssId: typeof track?.vssId === "string" ? track.vssId : "",
              isTranslatable: Boolean(track?.isTranslatable),
              isDefault: Boolean(track?.isDefault),
            })),
          };
        }
        await sleep(250);
      }

      return { videoId: confirmedVideoId, tracks: [] };
    },
  });

  return results?.[0]?.result || { videoId: "", tracks: [] };
}

/**
 * Retrieves the selected caption URL inside the YouTube page's MAIN world.
 * This keeps the request in YouTube's signed-in page context, including the
 * cookies and visitor state that some native caption tracks require. A fresh
 * content string is returned instead of parsing JSON inside the page.
 */
async function fetchCaptionTextFromPage(tabId, captionUrl) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    args: [
      captionUrl,
      YOUTUBE_CAPTION_MAX_RESPONSE_BYTES,
      YOUTUBE_REQUEST_TIMEOUT_MS,
    ],
    func: async (requestedUrl, maxBytes, requestTimeoutMs) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
      try {
        const url = new URL(requestedUrl);
        if (
          url.protocol !== "https:" ||
          !/(^|\.)youtube\.com$/i.test(url.hostname) ||
          url.pathname !== "/api/timedtext"
        ) {
          return {
            ok: false,
            status: 0,
            error: "YouTube returned an unsupported caption URL.",
          };
        }

        const response = await fetch(url.toString(), {
          credentials: "include",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const text = await response.text();
        if (new TextEncoder().encode(text).byteLength > maxBytes) {
          return {
            ok: false,
            status: response.status,
            error: "YouTube returned a subtitle track larger than 8 MiB.",
          };
        }
        return { ok: response.ok, status: response.status, text };
      } catch (error) {
        return {
          ok: false,
          status: 0,
          error:
            error?.name === "AbortError"
              ? "YouTube subtitle request timed out. Trying another subtitle method."
              : error?.message || "YouTube subtitle request failed.",
        };
      } finally {
        clearTimeout(timeoutId);
      }
    },
  });

  return results?.[0]?.result || {
    ok: false,
    status: 0,
    error: "The YouTube page did not return subtitle data.",
  };
}

/**
 * Tries the short-lived caption URLs that Chrome observed while the native
 * YouTube player was loading the selected track. This is a fallback for page
 * builds that hide protected requests from performance.getEntriesByType().
 */
async function fetchObservedCaptionTextFromPage(
  tabId,
  videoId,
  languageCode,
  observedAfter,
) {
  const snapshot = [...(observedYouTubeCaptionRequests.get(tabId) || [])]
    .filter((item) => item.observedAt >= observedAfter)
    .reverse();

  for (const item of snapshot) {
    const url = YTD_YOUTUBE_TRANSCRIPT.normalizeObservedCaptionUrl(
      item.url,
      videoId,
      languageCode,
    );
    if (!url) continue;
    const response = await fetchCaptionTextFromPage(tabId, url);
    if (response.ok && String(response.text || "").trim()) return response;
  }

  return {
    ok: false,
    status: 0,
    error: "YouTube did not expose a reusable native subtitle response.",
  };
}

/**
 * Some current YouTube caption tracks require a runtime Proof-of-Origin token
 * (PoToken). The captionTracks baseUrl intentionally omits that token and then
 * returns HTTP 200 with an empty body. Ask YouTube's own player to load the
 * selected native track, find the successful timedtext request in Resource
 * Timing, and reuse that exact session-bound URL while it is still fresh.
 */
async function fetchCaptionTextThroughPlayer(
  tabId,
  videoId,
  selectedTrack,
) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    args: [
      videoId,
      selectedTrack.languageCode,
      selectedTrack.kind || "",
      selectedTrack.vssId || "",
      YOUTUBE_CAPTION_MAX_RESPONSE_BYTES,
      YOUTUBE_REQUEST_TIMEOUT_MS,
    ],
    func: async (
      expectedVideoId,
      languageCode,
      trackKind,
      vssId,
      maxBytes,
      requestTimeoutMs,
    ) => {
      const sleep = (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds));
      const attemptedUrls = new Set();
      const baseLanguageOf = (value) =>
        String(value || "").trim().toLowerCase().split("-")[0];
      const expectedBaseLanguage = baseLanguageOf(languageCode);

      const isMatchingCaptionUrl = (value) => {
        try {
          const url = new URL(value);
          if (
            url.protocol !== "https:" ||
            !/(^|\.)youtube\.com$/i.test(url.hostname) ||
            url.pathname !== "/api/timedtext" ||
            url.searchParams.get("v") !== expectedVideoId
          ) {
            return false;
          }
          // The player labels the same track "en", "en-US" or "en-GB"
          // depending on the build, and omits the parameter entirely on some
          // requests. Requiring an exact match discarded usable URLs.
          const requestLanguage = baseLanguageOf(url.searchParams.get("lang"));
          if (!expectedBaseLanguage || !requestLanguage) return true;
          return requestLanguage === expectedBaseLanguage;
        } catch {
          return false;
        }
      };

      // performance.getEntriesByType("resource") reads a buffer that holds
      // only 250 entries by default. A watch page passes that within seconds
      // of playback because every media segment is a resource entry, after
      // which the caption request we are looking for is silently dropped —
      // the main reason this fallback worked on a freshly loaded page and
      // failed once the video had been playing for a while. A
      // PerformanceObserver keeps receiving entries regardless of the buffer.
      const observedCaptionUrls = [];
      const rememberUrl = (value) => {
        const url = String(value || "");
        if (!url || !isMatchingCaptionUrl(url)) return;
        const existing = observedCaptionUrls.indexOf(url);
        if (existing !== -1) observedCaptionUrls.splice(existing, 1);
        observedCaptionUrls.push(url);
        if (observedCaptionUrls.length > 60) observedCaptionUrls.shift();
      };

      let captionObserver = null;
      try {
        performance.setResourceTimingBufferSize?.(1000);
      } catch {
        // A page-imposed limit is not fatal; the observer below still works.
      }
      try {
        captionObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) rememberUrl(entry?.name);
        });
        // "buffered" replays whatever is still in the resource buffer, so an
        // already-loaded caption track is picked up without a fresh request.
        captionObserver.observe({ type: "resource", buffered: true });
      } catch {
        captionObserver = null;
      }

      const recentCaptionUrls = () => {
        try {
          for (const entry of performance.getEntriesByType("resource")) {
            rememberUrl(entry?.name);
          }
        } catch {
          // Fall back to whatever the observer has already collected.
        }
        return [...observedCaptionUrls].reverse();
      };

      const fetchCaptionUrl = async (value) => {
        if (attemptedUrls.has(value)) return null;
        attemptedUrls.add(value);
        const controller = new AbortController();
        const timeoutId = setTimeout(
          () => controller.abort(),
          requestTimeoutMs,
        );
        try {
          const url = new URL(value);
          // The player may currently be displaying a YouTube-translated
          // caption track. Keep its PoToken/session parameters but always
          // request the native source language selected above.
          url.searchParams.delete("tlang");
          url.searchParams.set("fmt", "json3");
          const response = await fetch(url.toString(), {
            credentials: "include",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          });
          const text = await response.text();
          if (!response.ok || !text.trim()) return null;
          if (new TextEncoder().encode(text).byteLength > maxBytes) {
            return {
              ok: false,
              status: response.status,
              error: "YouTube returned a subtitle track larger than 8 MiB.",
            };
          }
          return { ok: true, status: response.status, text };
        } catch {
          return null;
        } finally {
          clearTimeout(timeoutId);
        }
      };

      const tryObservedRequests = async () => {
        for (const url of recentCaptionUrls()) {
          const result = await fetchCaptionUrl(url);
          if (result) return result;
        }
        return null;
      };

      const activateCaptionTrack = async () => {
        const player = document.getElementById("movie_player");
        if (!player) return false;

        player.loadModule?.("captions");
        await sleep(100);
        const trackList = player.getOption?.("captions", "tracklist");
        const playerTrack = Array.isArray(trackList)
          ? trackList.find((track) => {
              const sameLanguage =
                baseLanguageOf(track?.languageCode) === expectedBaseLanguage;
              const sameKind = !trackKind || track?.kind === trackKind;
              const candidateVssId = track?.vssId || track?.vss_id || "";
              const sameVssId = !vssId || candidateVssId === vssId;
              return sameLanguage && sameKind && sameVssId;
            }) ||
            trackList.find(
              (track) =>
                baseLanguageOf(track?.languageCode) === expectedBaseLanguage,
            )
          : null;

        const target = playerTrack || { languageCode, kind: trackKind, vssId };
        // Selecting a track the player already shows is a no-op and issues no
        // network request, which left this fallback with nothing to observe.
        // Clear the selection first so re-selecting forces a real fetch.
        try {
          player.setOption?.("captions", "track", {});
          await sleep(120);
        } catch {
          // Older builds reject an empty track; selecting directly still works.
        }
        player.setOption?.("captions", "track", target);
        try {
          player.setOption?.("captions", "reload", true);
        } catch {
          // Not present in every player build.
        }
        return true;
      };

      try {
        // The player may already have loaded this track before the side panel
        // opened. Reuse that request without changing playback state.
        let captured = await tryObservedRequests();
        if (captured) return captured;

        let playerReady = false;
        try {
          playerReady = await activateCaptionTrack();
        } catch {
          // Continue polling: a request may already be in flight even if an
          // internal player method differs in this YouTube build.
          playerReady = Boolean(document.getElementById("movie_player"));
        }

        if (!playerReady) {
          return {
            ok: false,
            status: 0,
            error:
              "The YouTube player is not ready. Refresh the page and try again.",
          };
        }

        for (let attempt = 0; attempt < 48; attempt += 1) {
          await sleep(125);
          captured = await tryObservedRequests();
          if (captured) return captured;

          // Halfway through, ask the player once more. A track selection made
          // while the player was still buffering is sometimes dropped.
          if (attempt === 24) {
            try {
              await activateCaptionTrack();
            } catch {
              // Keep polling with whatever the first attempt triggered.
            }
          }
        }

        return {
          ok: false,
          status: 0,
          error:
            "YouTube did not expose the protected subtitle response. Turn on captions in the player once, then try again.",
        };
      } finally {
        try {
          captionObserver?.disconnect();
        } catch {
          // Nothing to clean up.
        }
      }
    },
  });

  return results?.[0]?.result || {
    ok: false,
    status: 0,
    error: "The YouTube player did not return protected subtitle data.",
  };
}

/**
 * Uses YouTube's own searchable-transcript API, the same data source behind
 * the watch page's "Show transcript" panel. Unlike /api/timedtext, this API
 * does not require a caption PoToken. Requests run in the active page context
 * with YouTube's current InnerTube configuration and session credentials.
 */
async function fetchTranscriptPanelDataFromPage(
  tabId,
  videoId,
  preferredLanguage,
  trackKind = "",
) {
  // A malformed language code must not abort the whole lookup: an empty
  // candidate list still leaves the panel params read from /next, and the
  // caller still has the timedtext fallbacks.
  let directTranscriptParams = [];
  try {
    directTranscriptParams =
      YTD_YOUTUBE_TRANSCRIPT.buildDirectTranscriptParamVariants(
        videoId,
        preferredLanguage,
        trackKind,
      );
  } catch (error) {
    console.warn(
      "[youtube-digest-reactor] Could not build transcript params:",
      error,
    );
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    args: [
      videoId,
      preferredLanguage,
      YOUTUBE_CAPTION_MAX_RESPONSE_BYTES,
      YOUTUBE_REQUEST_TIMEOUT_MS,
      directTranscriptParams,
    ],
    func: async (
      expectedVideoId,
      languageCode,
      maxBytes,
      requestTimeoutMs,
      fallbackParamsList,
    ) => {
      try {
        const config = window.ytcfg;
        const apiKey = config?.get?.("INNERTUBE_API_KEY") || "";
        const context = config?.get?.("INNERTUBE_CONTEXT");
        if (!context?.client) {
          return {
            ok: false,
            status: 0,
            error: "The YouTube transcript client is not ready.",
          };
        }

        const clientName =
          config?.get?.("INNERTUBE_CONTEXT_CLIENT_NAME") ||
          context.client.clientName ||
          "1";
        const clientVersion =
          config?.get?.("INNERTUBE_CONTEXT_CLIENT_VERSION") ||
          context.client.clientVersion ||
          "";
        const headers = { "Content-Type": "application/json" };
        if (clientName) headers["X-YouTube-Client-Name"] = String(clientName);
        if (clientVersion) {
          headers["X-YouTube-Client-Version"] = String(clientVersion);
        }

        const request = async (method, body) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(
            () => controller.abort(),
            requestTimeoutMs,
          );
          const query = new URLSearchParams({ prettyPrint: "false" });
          if (apiKey) query.set("key", apiKey);
          try {
            const response = await fetch(
              `/youtubei/v1/${method}?${query.toString()}`,
              {
                method: "POST",
                credentials: "include",
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
              },
            );
            if (!response.ok) {
              return { ok: false, status: response.status, data: null };
            }
            return {
              ok: true,
              status: response.status,
              data: await response.json(),
            };
          } catch (error) {
            return {
              ok: false,
              status: 0,
              data: null,
              error:
                error?.name === "AbortError"
                  ? "YouTube transcript request timed out."
                  : error?.message || "YouTube transcript request failed.",
            };
          } finally {
            clearTimeout(timeoutId);
          }
        };

        const nextBody = {
          context,
          videoId: expectedVideoId,
          contentCheckOk: true,
          racyCheckOk: true,
        };
        let nextResult = await request("next", nextBody);
        // /next occasionally answers a cold session with 5xx or a truncated
        // payload. One retry costs little and removes a recurring source of
        // "no transcript" on videos that do have one.
        if (!nextResult.ok) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          nextResult = await request("next", nextBody);
        }

        // The searchable-transcript endpoint has moved between the engagement
        // panel list, the description's "Show transcript" button and nested
        // continuation renderers across YouTube builds. Reading one fixed path
        // meant a layout change looked exactly like a missing transcript, so
        // collect every getTranscriptEndpoint the response carries.
        const collectTranscriptParams = (data) => {
          const found = [];
          let visited = 0;
          const walk = (node, depth) => {
            if (
              !node ||
              typeof node !== "object" ||
              depth > 24 ||
              visited >= 200_000 ||
              found.length >= 8
            ) {
              return;
            }
            visited += 1;
            const candidate = node?.getTranscriptEndpoint?.params;
            if (
              typeof candidate === "string" &&
              candidate &&
              !found.includes(candidate)
            ) {
              found.push(candidate);
            }
            if (Array.isArray(node)) {
              for (const item of node) walk(item, depth + 1);
              return;
            }
            for (const value of Object.values(node)) walk(value, depth + 1);
          };
          walk(data, 0);
          return found;
        };

        const hasTranscriptContent = (data) => {
          try {
            const serialized = JSON.stringify(data || {});
            return (
              serialized.includes('"transcriptSegmentRenderer"') ||
              serialized.includes('"transcriptCueRenderer"')
            );
          } catch {
            return false;
          }
        };

        const candidates = [];
        for (const params of nextResult.ok
          ? collectTranscriptParams(nextResult.data)
          : []) {
          if (!candidates.includes(params)) candidates.push(params);
        }
        for (const params of Array.isArray(fallbackParamsList)
          ? fallbackParamsList
          : []) {
          if (typeof params === "string" && params && !candidates.includes(params)) {
            candidates.push(params);
          }
        }

        let transcriptResult = {
          ok: false,
          status: nextResult.status || 0,
          data: null,
          error:
            nextResult.error ||
            "YouTube did not provide transcript-panel metadata.",
        };

        for (const params of candidates) {
          const result = await request("get_transcript", { context, params });
          if (result.ok && hasTranscriptContent(result.data)) {
            transcriptResult = result;
            break;
          }
          // Keep the first successful-but-empty response so the caller sees a
          // real status instead of the placeholder error above.
          if (result.ok && !transcriptResult.ok) transcriptResult = result;
        }

        if (!transcriptResult.ok) {
          return {
            ok: false,
            status: transcriptResult.status,
            error:
              transcriptResult.error ||
              `YouTube transcript request failed (${transcriptResult.status}).`,
          };
        }

        const findSearchPanel = (data) => {
          for (const action of data?.actions || []) {
            const panel =
              action?.updateEngagementPanelAction?.content?.transcriptRenderer
                ?.content?.transcriptSearchPanelRenderer;
            if (panel) return panel;
          }
          return null;
        };
        const languageMenu = (data) =>
          findSearchPanel(data)?.footer?.transcriptFooterRenderer?.languageMenu
            ?.sortFilterSubMenuRenderer?.subMenuItems || [];

        // The default panel follows YouTube's current UI selection. If the
        // source video is English but a translated transcript is selected,
        // reload the panel's English continuation instead.
        if (String(languageCode || "").toLowerCase().startsWith("en")) {
          const menu = languageMenu(transcriptResult.data);
          const selected = menu.find((item) => item?.selected);
          const selectedIsEnglish = /english/i.test(selected?.title || "");
          const english = menu.find((item) => /english/i.test(item?.title || ""));
          const continuation =
            english?.continuation?.reloadContinuationData?.continuation || "";
          if (!selectedIsEnglish && continuation) {
            const englishResult = await request("get_transcript", {
              context,
              continuation,
            });
            if (englishResult.ok) transcriptResult = englishResult;
          }
        }

        const serialized = JSON.stringify(transcriptResult.data);
        if (new TextEncoder().encode(serialized).byteLength > maxBytes) {
          return {
            ok: false,
            status: transcriptResult.status,
            error: "YouTube returned transcript-panel data larger than 8 MiB.",
          };
        }
        return {
          ok: true,
          status: transcriptResult.status,
          payload: transcriptResult.data,
        };
      } catch (error) {
        return {
          ok: false,
          status: 0,
          error: error?.message || "YouTube transcript-panel request failed.",
        };
      }
    },
  });

  return results?.[0]?.result || {
    ok: false,
    status: 0,
    error: "The YouTube page did not return transcript-panel data.",
  };
}

/**
 * Fetches a native subtitle track already exposed to the current YouTube page.
 * No transcript provider account, API key, generated transcript, or audio
 * upload is involved. English is preferred, with a creator-provided track
 * preferred over automatic captions when both exist.
 */
async function handleFetchTranscript(videoId, preferredTabId) {
  try {
    // Validate before the video ID is compared against tabs or passed to the
    // page context. The canonical URL itself is not sent anywhere.
    YTD_SETTINGS.canonicalYouTubeUrl(videoId);
    const tab = await findWatchTab(videoId, preferredTabId);
    if (!tab?.id) {
      return {
        success: false,
        error: "VIDEO_TAB_NOT_FOUND",
        message: "Open this YouTube video in the active tab and try again.",
      };
    }

    const pageData = await readCaptionTracksFromPage(tab.id, videoId);
    if (pageData.videoId !== videoId) {
      return {
        success: false,
        error: "VIDEO_CHANGED",
        message: "The YouTube video changed while subtitles were loading. Try again.",
      };
    }

    const track = YTD_YOUTUBE_TRANSCRIPT.chooseCaptionTrack(
      pageData.tracks,
      "en",
    );
    if (!track) {
      return {
        success: false,
        error: "NO_TRANSCRIPT",
        message:
          "This video does not currently expose a native YouTube caption track. Check the player's CC button; if captions are unavailable there, the plugin cannot retrieve a transcript for this video.",
      };
    }

    // Caption requests seen while the user was already watching with captions
    // on are the most likely to carry a still-valid token. They were being
    // discarded here, which left the fallback dependent on the player issuing
    // a brand-new request. Requests for other videos are filtered out by
    // video ID when they are read back, so keeping them is safe.
    const captionObservationFloor =
      Date.now() - YOUTUBE_CAPTION_OBSERVATION_TTL_MS;

    const transcriptPanelResponse = await fetchTranscriptPanelDataFromPage(
      tab.id,
      videoId,
      track.languageCode,
      track.kind || "",
    );
    if (transcriptPanelResponse.ok) {
      const panelTranscript =
        YTD_YOUTUBE_TRANSCRIPT.parseTranscriptPanelResponse(
          transcriptPanelResponse.payload,
          track.languageCode,
        );
      if (panelTranscript.length) {
        return YTD_YOUTUBE_TRANSCRIPT.formatTranscriptResult(
          panelTranscript,
          track.languageCode,
        );
      }
    }

    const captionUrl = YTD_YOUTUBE_TRANSCRIPT.buildJson3CaptionUrl(
      track.baseUrl,
    );
    let captionResponse = await fetchCaptionTextFromPage(tab.id, captionUrl);
    if (!captionResponse.ok || !String(captionResponse.text || "").trim()) {
      // Try the already-observed, token-bearing URLs first: they cost one
      // request, while driving the player costs up to six seconds.
      const observedResponse = await fetchObservedCaptionTextFromPage(
        tab.id,
        videoId,
        track.languageCode,
        captionObservationFloor,
      );
      if (observedResponse.ok && String(observedResponse.text || "").trim()) {
        captionResponse = observedResponse;
      } else {
        const playerAttemptStartedAt = Date.now();
        const playerResponse = await fetchCaptionTextThroughPlayer(
          tab.id,
          videoId,
          track,
        );
        if (playerResponse.ok && String(playerResponse.text || "").trim()) {
          captionResponse = playerResponse;
        } else {
          // Driving the player can trigger a caption request whose response
          // the page context could not read back. Chrome still observed the
          // URL, so retry with whatever appeared during that attempt.
          const retriedResponse = await fetchObservedCaptionTextFromPage(
            tab.id,
            videoId,
            track.languageCode,
            playerAttemptStartedAt,
          );
          captionResponse = retriedResponse.ok
            ? retriedResponse
            : playerResponse;
        }
      }
    }
    if (!captionResponse.ok) {
      return {
        success: false,
        error: "YOUTUBE_CAPTION_REQUEST_FAILED",
        message:
          captionResponse.error ||
          `YouTube could not return the subtitle track (${captionResponse.status}).`,
      };
    }

    const payload = YTD_YOUTUBE_TRANSCRIPT.parseJson3CaptionText(
      captionResponse.text,
    );
    const transcript = YTD_YOUTUBE_TRANSCRIPT.parseJson3Transcript(
      payload,
      track.languageCode,
    );
    return YTD_YOUTUBE_TRANSCRIPT.formatTranscriptResult(
      transcript,
      track.languageCode,
    );
  } catch (error) {
    console.error("Transcript fetch error:", error);
    return {
      success: false,
      error: "YOUTUBE_TRANSCRIPT_FAILED",
      message: error.message || "Failed to read subtitles from YouTube.",
    };
  }
}

// ============================================================
// JSON HELPER
// ============================================================

/**
 * Parses JSON returned by an LLM, tolerating the small mistakes they sometimes
 * make. Some models occasionally emit a trailing
 * comma before a ] or }, or wraps the JSON in prose / code fences. Plain
 * JSON.parse throws on those, which is what caused the "Unexpected token ']'"
 * error on the Overview tab. This function strips fences, isolates the outer
 * JSON object, removes trailing commas, and only then parses.
 *
 * @param {string} text - The raw text from the model
 * @returns {Object} - The parsed object (throws if still unparseable)
 */
function parseLooseJson(text) {
  let cleaned = (text || "").trim();

  // Strip ```json ... ``` style code fences
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  }

  // Isolate the outermost { ... } in case the model added a sentence around it
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch (firstError) {
    // Most common LLM slip: a trailing comma right before a } or ].
    // e.g. ["a", "b", ]  ->  ["a", "b" ]
    const repaired = cleaned.replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(repaired);
  }
}

// ============================================================
// AI ANALYSIS
// ============================================================

/**
 * Sends the transcript to the configured AI provider for analysis.
 *
 * The prompt asks the model to produce chapters covering the whole video
 * and 3-5 key quotes with timestamps.
 *
 * @param {string} transcriptText - The full transcript as plain text
 * @param {string} videoTitle - The video title
 * @param {string} channelName - The channel name
 * @returns {Object} - { success, analysis } or { success: false, error }
 */
async function handleAnalyzeTranscript(
  transcriptText,
  videoTitle,
  channelName,
  videoDescription,
  videoDuration,
) {
  try {
    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return {
        success: false,
        error: "NO_AI_KEY",
        message:
          "AI API key not configured. Open youtube-digest-reactor Settings.",
      };
    }

    // Convert duration to MM:SS format for context
    // The transcript text is already prefixed with [M:SS] markers. Its LAST
    // marker is the most reliable signal of where the content actually ends —
    // more trustworthy than the duration metadata, which is sometimes missing
    // or wrong. We use the larger of (metadata duration, last transcript stamp).
    let lastTranscriptSeconds = 0;
    const stampMatches = transcriptText.match(/\[(\d+):(\d{2})\]/g) || [];
    if (stampMatches.length) {
      const last =
        stampMatches[stampMatches.length - 1].match(/\[(\d+):(\d{2})\]/);
      lastTranscriptSeconds = parseInt(last[1]) * 60 + parseInt(last[2]);
    }

    const effectiveSeconds = Math.max(
      Math.floor(videoDuration || 0),
      lastTranscriptSeconds,
    );
    const durationMinutes = Math.floor(effectiveSeconds / 60);
    const durationSeconds = Math.floor(effectiveSeconds % 60);
    const durationFormatted = `${durationMinutes}:${String(durationSeconds).padStart(2, "0")}`;
    const maxTimestampSeconds = effectiveSeconds;

    // The "last chapter must be after" threshold (75% in) forces the model to
    // cover the WHOLE video instead of front-loading chapters near the start.
    // We do NOT prescribe a chapter count — the model picks the natural splits.
    const lateThresholdSeconds = Math.floor(effectiveSeconds * 0.75);
    const lateThreshold = `${Math.floor(lateThresholdSeconds / 60)}:${String(
      lateThresholdSeconds % 60,
    ).padStart(2, "0")}`;

    const promptVariables = {
      durationFormatted,
      lateThreshold,
      maxTimestampSeconds,
      videoTitle: videoTitle || "Unknown",
      channelName: channelName || "Unknown",
      videoDescription: videoDescription || "No description available",
      transcriptText,
    };
    const systemPrompt = await loadPromptSection(
      "analysis.md",
      "System prompt",
      promptVariables,
    );
    const userPrompt = await loadPromptSection(
      "analysis.md",
      "User prompt",
      promptVariables,
    );

    debugLog("[youtube-digest-reactor] Requesting video analysis", settings.aiModel);
    const { text: responseText } = await requestAiCompletion({
      maxTokens: 8192,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    // Parse the JSON, tolerating trailing commas / stray prose
    let analysis = parseLooseJson(responseText);

    // Treat every model response as untrusted data. Rebuild the supported
    // schema and derive display timestamps from validated numeric seconds.
    analysis = validateAndFixTimestamps(analysis, maxTimestampSeconds);

    return {
      success: true,
      analysis: analysis,
    };
  } catch (error) {
    console.error("Analysis error:", error);
    if (error.status === 401) {
      return {
        success: false,
        error: "INVALID_AI_KEY",
        message: "The AI provider rejected the API key.",
      };
    }
    if (error.status === 429) {
      return {
        success: false,
        error: "RATE_LIMITED",
        message: "The AI provider rate-limited this request. Try again shortly.",
      };
    }
    return {
      success: false,
      error: error.message || "Failed to analyze transcript",
    };
  }
}

/**
 * Finds language-learning material while preserving exact subtitle text.
 * IDs and quoted phrases are validated against the supplied source so model
 * hallucinations never become transcript highlights.
 */
async function handleAnalyzeStudyContent(segments, videoTitle) {
  try {
    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return {
        success: false,
        error: "AI API key not configured. Open youtube-digest-reactor Settings.",
      };
    }
    const sourceSegments = (Array.isArray(segments) ? segments : [])
      .filter(
        (segment) =>
          typeof segment?.id === "string" &&
          typeof segment?.text === "string" &&
          segment.text.trim(),
      )
      .slice(0, 120)
      .map((segment) => ({
        id: segment.id.slice(0, 100),
        start: Math.max(0, Number(segment.start) || 0),
        text: segment.text.trim().slice(0, 600),
      }));
    if (!sourceSegments.length) {
      return { success: false, error: "No transcript segments to analyze." };
    }
    const variables = {
      videoTitle: String(videoTitle || "Unknown").slice(0, 500),
      transcriptJson: JSON.stringify(sourceSegments),
    };
    const systemPrompt = await loadPromptSection(
      "study.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "study.md",
      "User prompt",
      variables,
    );
    const { text } = await requestAiCompletion({
      temperature: 0.2,
      maxTokens: 4096,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
    const raw = parseLooseJson(text);
    const sourceById = new Map(sourceSegments.map((segment) => [segment.id, segment]));
    const validate = (items, limit) =>
      (Array.isArray(items) ? items : [])
        .filter((item) => {
          const segment = sourceById.get(item?.segmentId);
          return (
            segment &&
            typeof item?.text === "string" &&
            item.text.trim() &&
            segment.text.toLocaleLowerCase().includes(
              item.text.trim().toLocaleLowerCase(),
            )
          );
        })
        .slice(0, limit)
        .map((item) => ({
          text: item.text.trim().slice(0, 500),
          segmentId: item.segmentId,
          meaning: String(item.meaning || "").trim().slice(0, 500),
          reason: String(item.reason || "").trim().slice(0, 500),
        }));
    return {
      success: true,
      insights: {
        words: validate(raw.words, 18),
        chunks: validate(raw.chunks, 12),
        quotes: validate(raw.quotes, 10),
      },
    };
  } catch (error) {
    console.error("Study analysis error:", error);
    return {
      success: false,
      error: error.message || "Failed to analyze learning points",
    };
  }
}

/**
 * Validates all timestamps in the analysis and fixes any that exceed video duration.
 * This is a safety net to prevent hallucinated timestamps from reaching the UI.
 *
 * @param {Object} analysis - The parsed analysis from the AI provider
 * @param {number} maxSeconds - Maximum valid timestamp in seconds
 * @returns {Object} - Analysis with validated timestamps
 */
function validateAndFixTimestamps(analysis, maxSeconds) {
  const safeMax =
    Number.isFinite(Number(maxSeconds)) && Number(maxSeconds) > 0
      ? Number(maxSeconds)
      : Number.MAX_SAFE_INTEGER;

  // Helper to format seconds as MM:SS
  const formatTimestamp = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  const safeString = (value, maxLength) =>
    typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  const safeSeconds = (value) => {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > safeMax) {
      return null;
    }
    return Math.floor(seconds);
  };

  const chapters = (Array.isArray(analysis?.chapters) ? analysis.chapters : [])
    .slice(0, 100)
    .map((chapter) => {
      const seconds = safeSeconds(chapter?.timestampSeconds);
      const title = safeString(chapter?.title, 300);
      if (seconds === null || !title) return null;
      return {
        title,
        summary: safeString(chapter?.summary, 1500),
        timestampSeconds: seconds,
        timestamp: formatTimestamp(seconds),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds);

  const keyQuotes = (
    Array.isArray(analysis?.keyQuotes) ? analysis.keyQuotes : []
  )
    .slice(0, 50)
    .map((quote) => {
      const seconds = safeSeconds(quote?.timestampSeconds);
      const text = safeString(quote?.quote, 3000);
      if (seconds === null || !text) return null;
      return {
        quote: text,
        timestampSeconds: seconds,
        timestamp: formatTimestamp(seconds),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds);

  const keyMoments = (
    Array.isArray(analysis?.keyMoments) ? analysis.keyMoments : []
  )
    .map(safeSeconds)
    .filter((seconds) => seconds !== null)
    .slice(0, 100);

  return { chapters, keyQuotes, keyMoments };
}

// ============================================================
// VIDEO INFO EXTRACTION
// ============================================================

/**
 * Gets video info (title, channel, description) from the active YouTube tab.
 * We do this by asking the content script to read the page.
 */
async function handleGetVideoInfo(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      action: "getVideoInfo",
    });
    return response;
  } catch (error) {
    return { title: "", channelName: "", description: "" };
  }
}

// ============================================================
// EXPLAIN SELECTION
// ============================================================

/**
 * Explains selected text using the configured AI provider.
 * Provides context, definitions, and clarification for complex terms.
 *
 * @param {string} selectedText - The text the user selected
 * @param {string} transcriptContext - Surrounding transcript for context
 * @param {string} videoTitle - Video title for additional context
 * @returns {Object} - { success, explanation } or { success: false, error }
 */
// ============================================================
// NOTE MANAGEMENT
// ============================================================

/**
 * Saves a note at a timestamp. Exact selected text is stored directly.
 * Other note requests find the relevant transcript line and clean it up.
 */
async function handleSaveNote(
  videoId,
  timestamp,
  videoTitle,
  channelName,
  selectedText,
  tabId,
) {
  try {
    const canonicalVideoUrl = YTD_SETTINGS.canonicalYouTubeUrl(videoId);
    const safeTimestamp = Math.max(0, Math.floor(Number(timestamp) || 0));
    const exactSelectedText =
      typeof selectedText === "string"
        ? selectedText.replace(/\s+/g, " ").trim().slice(0, 3000)
        : "";

    // A selected transcript note is already the exact text the user wants.
    // Save it directly without a transcript fetch or an AI cleanup request.
    if (exactSelectedText) {
      const minutes = Math.floor(safeTimestamp / 60);
      const seconds = safeTimestamp % 60;
      const note = {
        id: `note_${Date.now()}`,
        videoId,
        videoTitle:
          typeof videoTitle === "string"
            ? videoTitle.slice(0, 500)
            : "Untitled Video",
        channelName:
          typeof channelName === "string" ? channelName.slice(0, 300) : "",
        timestamp: `${minutes}:${String(seconds).padStart(2, "0")}`,
        timestampSeconds: safeTimestamp,
        timestampedUrl: `${canonicalVideoUrl}&t=${safeTimestamp}s`,
        text: exactSelectedText,
        rawText: exactSelectedText,
        createdAt: Date.now(),
      };

      await saveNoteToStorage(note);
      chrome.runtime.sendMessage({ action: "noteSaved", note }).catch(() => {});
      return { success: true, note };
    }

    // First, try to get the transcript from the digest cache. The side panel
    // saves digests to chrome.storage.LOCAL. Reusing it avoids another read of
    // the active YouTube page when a note is saved.
    let transcript = null;
    try {
      const cached = await chrome.storage.local.get(`digest_${videoId}`);
      if (cached[`digest_${videoId}`]?.transcript) {
        transcript = cached[`digest_${videoId}`].transcript;
        debugLog("[youtube-digest-reactor] Using cached transcript for note");
      }
    } catch (e) {
      debugLog("[youtube-digest-reactor] No cached transcript, fetching...");
    }

    // If no cached transcript, fetch it
    if (!transcript) {
      const transcriptResult = await handleFetchTranscript(videoId, tabId);
      if (!transcriptResult.success) {
        return { success: false, error: "Could not fetch transcript" };
      }
      transcript = transcriptResult.transcript;
    }

    // Find the transcript line at the current timestamp
    // Look for the line that contains this timestamp (or the closest one before)
    let matchedLine = null;
    let matchedIndex = 0;
    let contextLines = [];
    let beforeLine = null; // a few sentences before
    let afterLine = null; // a few sentences after

    for (let i = 0; i < transcript.length; i++) {
      const line = transcript[i];
      if (
        line.start <= safeTimestamp &&
        (!transcript[i + 1] || transcript[i + 1].start > safeTimestamp)
      ) {
        matchedLine = line;
        matchedIndex = i;

        // Build a buffer of 2 lines before and 4 lines after the target.
        // This gives the model enough text to find a natural sentence boundary
        // and complete a thought that spans multiple short caption chunks.
        const beforeLines = [];
        for (let j = 1; j <= 2 && i - j >= 0; j++) {
          beforeLines.unshift(transcript[i - j].text);
        }
        if (beforeLines.length > 0) {
          beforeLine = beforeLines.join(" ");
        }

        const afterLines = [];
        for (let j = 1; j <= 4 && i + j < transcript.length; j++) {
          afterLines.push(transcript[i + j].text);
        }
        if (afterLines.length > 0) {
          afterLine = afterLines.join(" ");
        }

        // Get broader context (8 lines before and 12 lines after) for understanding
        const startIdx = Math.max(0, i - 8);
        const endIdx = Math.min(transcript.length - 1, i + 12);
        for (let j = startIdx; j <= endIdx; j++) {
          contextLines.push(transcript[j].text);
        }
        break;
      }
    }

    if (!matchedLine) {
      // Fallback: use the last line if timestamp is beyond transcript
      matchedLine = transcript[transcript.length - 1];
      matchedIndex = transcript.length - 1;

      // Get buffer sentence (only before, since we're at the end)
      const beforeLines = [];
      for (let j = 1; j <= 2 && matchedIndex - j >= 0; j++) {
        beforeLines.unshift(transcript[matchedIndex - j].text);
      }
      if (beforeLines.length > 0) {
        beforeLine = beforeLines.join(" ");
      }

      const startIdx = Math.max(0, matchedIndex - 8);
      for (let j = startIdx; j <= matchedIndex; j++) {
        contextLines.push(transcript[j].text);
      }
    }

    // Clean up the text with the configured AI provider.
    const cleanedText = await cleanupNoteText(
      matchedLine.text,
      beforeLine,
      afterLine,
      contextLines.join(" "),
      videoTitle,
    );

    // Format timestamp as MM:SS
    const minutes = Math.floor(safeTimestamp / 60);
    const seconds = safeTimestamp % 60;
    const formattedTimestamp = `${minutes}:${String(seconds).padStart(2, "0")}`;

    // Create timestamped URL
    const timestampedUrl = `${canonicalVideoUrl}&t=${safeTimestamp}s`;

    // Create the note object
    const note = {
      id: `note_${Date.now()}`,
      videoId: videoId,
      videoTitle:
        typeof videoTitle === "string"
          ? videoTitle.slice(0, 500)
          : "Untitled Video",
      channelName:
        typeof channelName === "string" ? channelName.slice(0, 300) : "",
      timestamp: formattedTimestamp,
      timestampSeconds: safeTimestamp,
      timestampedUrl: timestampedUrl,
      text: cleanedText,
      rawText: matchedLine.text,
      createdAt: Date.now(),
    };

    // Save to storage
    await saveNoteToStorage(note);

    // Notify side panel to refresh notes list
    chrome.runtime.sendMessage({ action: "noteSaved", note }).catch(() => {});

    return { success: true, note };
  } catch (error) {
    console.error("[youtube-digest-reactor] Save note error:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Cleans up transcript lines using the configured AI provider.
 * Takes the target line plus buffer sentences (1 before, 1 after).
 * Uses JSON output to prevent any preambles from appearing.
 */
async function cleanupNoteText(
  targetText,
  beforeText,
  afterText,
  fullContext,
  videoTitle,
) {
  const settings = await getSettings();
  if (!settings.aiApiKey) {
    return [beforeText, targetText, afterText].filter(Boolean).join(" ");
  }

  try {
    debugLog("[youtube-digest-reactor] Requesting note cleanup");
    const variables = {
      videoTitle: videoTitle || "Unknown",
      fullContext,
      beforeText: beforeText || "(none)",
      targetText,
      afterText: afterText || "(none)",
    };
    const systemPrompt = await loadPromptSection(
      "note-cleanup.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "note-cleanup.md",
      "User prompt",
      variables,
    );
    const { text: resultText } = await requestAiCompletion({
      maxTokens: 512,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    let result = resultText.trim() || targetText;

    // Parse the JSON response (tolerating trailing commas / fences).
    try {
      const parsed = parseLooseJson(result);
      if (typeof parsed.quote === "string" && parsed.quote.trim()) {
        return parsed.quote.trim().slice(0, 3000);
      }
    } catch (parseError) {
      console.warn(
        "[youtube-digest-reactor] JSON parse failed for note, stripping preambles:",
        parseError,
      );
      result = result.replace(
        /^(Here'?s?( the)?( cleaned)?( version)?:?\s*)/i,
        "",
      );
      result = result.replace(
        /^(The cleaned (quote|text|version)( is)?:?\s*)/i,
        "",
      );
      result = result.replace(/^(I will.*?:?\s*)/i, "");
      result = result.replace(/^(Cleaned:?\s*)/i, "");
      result = result.replace(/^["']|["']$/g, "");
    }

    return result.slice(0, 3000);
  } catch (e) {
    console.error("[youtube-digest-reactor] Cleanup error:", e);
  }

  // Return combined raw text if cleanup fails
  return [beforeText, targetText, afterText].filter(Boolean).join(" ");
}

/**
 * Saves a note to chrome.storage.local
 */
async function saveNoteToStorage(note) {
  const result = await chrome.storage.local.get("ytd_notes");
  const notes = result.ytd_notes || [];
  notes.unshift(note); // Add to beginning (newest first)

  // Keep only last 100 notes to prevent storage bloat
  if (notes.length > 100) {
    notes.splice(100);
  }

  await chrome.storage.local.set({ ytd_notes: notes });
}

/**
 * Gets notes from storage, optionally filtered by video ID
 */
async function handleGetNotes(videoId) {
  try {
    const result = await chrome.storage.local.get("ytd_notes");
    let notes = result.ytd_notes || [];

    if (videoId) {
      notes = notes.filter((n) => n.videoId === videoId);
    }

    return { success: true, notes };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

/**
 * Deletes a note by ID
 */
async function handleDeleteNote(noteId) {
  try {
    const result = await chrome.storage.local.get("ytd_notes");
    let notes = result.ytd_notes || [];
    notes = notes.filter((n) => n.id !== noteId);
    await chrome.storage.local.set({ ytd_notes: notes });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function handleExplainSelection(
  selectedText,
  transcriptContext,
  videoTitle,
) {
  try {
    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return {
        success: false,
        error: "NO_AI_KEY",
        message: "AI API key not configured.",
      };
    }

    const variables = {
      videoTitle: videoTitle || "Unknown",
      selectedText,
      transcriptContext: transcriptContext || "None",
    };
    const systemPrompt = await loadPromptSection(
      "explain.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "explain.md",
      "User prompt",
      variables,
    );

    debugLog("[youtube-digest-reactor] Requesting selection explanation");
    const { text: explanation } = await requestAiCompletion({
      maxTokens: 1024,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });

    return {
      success: true,
      explanation: explanation.trim(),
    };
  } catch (error) {
    console.error("Explain selection error:", error);
    return {
      success: false,
      error: error.message || "Failed to explain selection",
    };
  }
}

function normalizeLearningExplanation(value, selectedText, itemType) {
  const source = value && typeof value === "object" ? value : {};
  const cleanText = (input, limit = 1200) =>
    typeof input === "string" ? input.trim().slice(0, limit) : "";
  const examples = (Array.isArray(source.examples) ? source.examples : [])
    .filter((item) => item && typeof item.sentence === "string")
    .slice(0, 4)
    .map((item) => ({
      sentence: cleanText(item.sentence, 500),
      note: cleanText(item.note, 500),
    }))
    .filter((item) => item.sentence);
  const related = (Array.isArray(source.related) ? source.related : [])
    .map((item) => cleanText(item, 200))
    .filter(Boolean)
    .slice(0, 6);
  const englishDefinition = cleanText(source.englishDefinition);
  if (!englishDefinition) {
    throw new Error("The learning explanation did not contain an English definition.");
  }
  return {
    term: cleanText(selectedText, 300),
    type: itemType === "chunk" ? "chunk" : "word",
    englishDefinition,
    usage: cleanText(source.usage),
    chineseExplanation: cleanText(source.chineseExplanation),
    examples,
    related,
  };
}

async function handleExplainLearningItem(
  selectedText,
  itemType,
  transcriptContext,
  videoTitle,
) {
  try {
    const text = String(selectedText || "").trim().slice(0, 300);
    const type = itemType === "chunk" ? "chunk" : "word";
    if (!text) return { success: false, error: "No word or chunk selected." };
    const variables = {
      videoTitle: String(videoTitle || "Unknown").slice(0, 500),
      selectedText: text,
      itemType: type,
      transcriptContext: String(transcriptContext || "None").slice(0, 1600),
    };
    const systemPrompt = await loadPromptSection(
      "vocabulary.md",
      "System prompt",
      variables,
    );
    const userPrompt = await loadPromptSection(
      "vocabulary.md",
      "User prompt",
      variables,
    );
    const { text: responseText } = await requestAiCompletion({
      temperature: 0.2,
      maxTokens: 2048,
      responseFormat: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
    return {
      success: true,
      explanation: normalizeLearningExplanation(
        parseLooseJson(responseText),
        text,
        type,
      ),
    };
  } catch (error) {
    console.error("Learning explanation error:", error);
    return {
      success: false,
      error: error.message || "Failed to explain the learning item",
    };
  }
}

// ============================================================
// TRANSLATION — Translate transcript batches into Simplified Chinese
// ============================================================
// Uses a low temperature for consistent, natural translations.

/**
 * Shared base rules that every translation prompt includes.
 * These ensure translations sound natural rather than machine-translated.
 *
 * @param {string} targetLanguage - Must be 'zh'
 * @returns {Promise<string>} - The base translation rules
 */
async function getTranslationBaseRules(targetLanguage) {
  if (targetLanguage !== "zh") {
    throw new Error(`Unsupported translation target: ${targetLanguage}`);
  }
  const langName = "Simplified Chinese";
  const langSpecific = await loadPromptSection(
    "translation.md",
    "Chinese rules",
  );
  return loadPromptSection("translation.md", "Shared base rules", {
    langName,
    langSpecific,
  });
}

function validateTranscriptBatchRequest(content) {
  const segments = content?.segments;
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 16) {
    throw new Error("Transcript translation requires 1 to 16 segments");
  }

  const seenIds = new Set();
  let totalCharacters = 0;
  const normalized = segments.map((segment) => {
    const id = typeof segment?.id === "string" ? segment.id.trim() : "";
    const text = typeof segment?.text === "string" ? segment.text.trim() : "";
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(id) || seenIds.has(id)) {
      throw new Error("Transcript translation segment IDs must be unique and stable");
    }
    if (!text || text.length > 4000) {
      throw new Error("Transcript translation segment text is invalid or too long");
    }
    seenIds.add(id);
    totalCharacters += text.length;
    return { id, text };
  });
  if (totalCharacters > 12000) {
    throw new Error("Transcript translation batch is too large");
  }
  return normalized;
}

function looksLikeChineseTranslation(text, sourceText) {
  const latinLetters = (sourceText.match(/[A-Za-z]/g) || []).length;
  if (latinLetters < 20) return true;
  return /[\u3400-\u9fff]/.test(text);
}

/**
 * Aligns untrusted model output by exact stable ID. Missing, duplicated,
 * unknown, empty, or clearly non-Chinese values become explicit row errors.
 */
function normalizeTranslatedSegmentBatch(parsed, sourceSegments) {
  const candidates = Array.isArray(parsed?.segments) ? parsed.segments : [];
  const sourceById = new Map(sourceSegments.map((segment) => [segment.id, segment]));
  const translatedById = new Map();

  candidates.forEach((candidate) => {
    if (
      typeof candidate?.id !== "string" ||
      typeof candidate?.text !== "string" ||
      !sourceById.has(candidate.id) ||
      translatedById.has(candidate.id)
    ) {
      return;
    }
    const text = candidate.text.trim();
    const source = sourceById.get(candidate.id);
    if (text && looksLikeChineseTranslation(text, source.text)) {
      translatedById.set(candidate.id, text);
    }
  });

  return {
    segments: sourceSegments.map((source) => ({
      id: source.id,
      text: translatedById.get(source.id) || "",
      error: translatedById.has(source.id)
        ? ""
        : "Missing or invalid Chinese translation",
    })),
  };
}

/**
 * Translates content using the configured AI provider.
 * @param {Object} content - JSON object containing semantic transcript segments
 * @param {string} contentType - 'transcriptBatch' or 'interfaceBatch'
 * @param {string} targetLanguage - 'zh' for Simplified Chinese
 * @param {string} videoTitle - The video title (for context)
 * @returns {Object} - { success, translatedContent } or { success: false, error }
 */
async function handleTranslateContent(
  content,
  contentType,
  targetLanguage,
  videoTitle,
) {
  try {
    if (targetLanguage !== "zh") {
      return {
        success: false,
        error: `Unsupported translation target: ${String(targetLanguage)}`,
      };
    }
    if (!["transcriptBatch", "interfaceBatch"].includes(contentType)) {
      return {
        success: false,
        error: `Unsupported translation content type: ${String(contentType)}`,
      };
    }

    const settings = await getSettings();
    if (!settings.aiApiKey) {
      return { success: false, error: "AI API key not configured" };
    }

    const sourceSegments = validateTranscriptBatchRequest(content);
    const langName = "Simplified Chinese";
    const baseRules = await getTranslationBaseRules(targetLanguage);
    const promptSection =
      contentType === "transcriptBatch"
        ? "Transcript batch translation"
        : "Interface content translation";
    const systemPrompt = await loadPromptSection(
      "translation.md",
      promptSection,
      {
        langName,
        videoTitle: videoTitle || "Unknown",
        baseRules,
      },
    );
    const userContent = JSON.stringify({ segments: sourceSegments });
    const translationOptions = {
      temperature: 0.2,
      // Headroom for a full batch: 16 segments of up to 320 characters each,
      // translated into Chinese and wrapped in JSON. Too low a ceiling
      // truncates the response mid-object and fails the whole batch.
      maxTokens: 4096,
      responseFormat: { type: "json_object" },
    };
    let result = await callAiTranslation(
      systemPrompt,
      userContent,
      translationOptions,
    );

    // JSON mode can rarely return an empty content string. The prompt
    // already requires JSON, so retry once without response_format.
    if (!result.success && result.code === "EMPTY_AI_RESPONSE") {
      result = await callAiTranslation(systemPrompt, userContent, {
        temperature: translationOptions.temperature,
        maxTokens: translationOptions.maxTokens,
      });
    }
    if (!result.success) return result;

    const parsed = parseLooseJson(result.text);
    const aligned = normalizeTranslatedSegmentBatch(parsed, sourceSegments);
    if (!aligned.segments.some((segment) => segment.text)) {
      return {
        success: false,
        error: "Translation returned no valid Chinese segments",
      };
    }
    return { success: true, translatedContent: aligned };
  } catch (error) {
    console.error("[youtube-digest-reactor] Translation error:", error);
    return { success: false, error: error.message || "Translation failed" };
  }
}

/**
 * Makes a single AI provider call for translation.
 * Uses temperature 0.3 for consistent, predictable translations.
 *
 * @param {string} systemPrompt - The system-level instructions
 * @param {string} userContent - The user message (content to translate)
 * @returns {Object} - { success, text } or { success: false, error }
 */
async function callAiTranslation(
  systemPrompt,
  userContent,
  { temperature = 0.3, maxTokens = 8192, responseFormat } = {},
) {
  try {
    const { text } = await requestAiCompletion({
      temperature,
      maxTokens,
      responseFormat,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
    });

    return { success: true, text };
  } catch (error) {
    if (error.status === 429) {
      return {
        success: false,
        error: "Rate limited — try again in a moment",
        code: "RATE_LIMITED",
      };
    }
    return { success: false, error: error.message, code: error.code };
  }
}

// Pure validators are exposed for the repository's Node tests only.
globalThis.__YTD_TRANSLATION_TESTING__ = {
  requestAiCompletion,
  callAiTranslation,
  validateTranscriptBatchRequest,
  normalizeTranslatedSegmentBatch,
  handleSaveNote,
  handleTranslateContent,
  closePanelForTab,
  updatePanelForTab,
  handleAnalyzeStudyContent,
  normalizeLearningExplanation,
  handleExplainLearningItem,
};
