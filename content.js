/**
 * CONTENT SCRIPT
 *
 * This script runs ON the YouTube page itself. It can see and modify
 * the YouTube page DOM (the HTML elements).
 *
 * It handles:
 * 1. Extracting video info (title, channel name) from the page
 * 2. Injecting "key moment" markers onto YouTube's progress bar
 * 3. Adding a "Digest" button to YouTube's action bar (next to Share/Save)
 *
 * Think of it like a robot sitting inside the YouTube tab,
 * reading the page and making small visual changes.
 */

const DEBUG = false;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};

// ============================================================
// GLOBAL STATE
// ============================================================

let ytdNoteButton = null;
let ytdNoteButtonTimer = null;
let ytdNoteKeyboardListenerAdded = false;
let ytdNoteButtonRetryTimer = null;
let ytdDigestButton = null;
let digestButtonObserver = null;
let digestButtonReconcileTimer = null;
let digestButtonResizeListenerAdded = false;
let ytdDigestClicksForVideo = 0;
let ytdPracticePlayback = null;
let ytdPracticeVideo = null;
let ytdImmersiveState = null;
let ytdImmersiveOverlay = null;
let ytdImmersiveLastSegmentId = "";
let ytdImmersivePosition = null;
let ytdImmersiveSize = null;
let ytdImmersiveResizeObserver = null;
let ytdImmersivePlaybackCleanup = null;

document.addEventListener("yt-navigate-start", () => {
  ytdDigestClicksForVideo = 0;
  ytdPracticePlayback = null;
  ytdPracticeVideo?.removeEventListener("timeupdate", practiceTimeUpdate);
  ytdImmersiveState = null;
  ytdImmersiveResizeObserver?.disconnect();
  ytdImmersiveResizeObserver = null;
  ytdImmersivePlaybackCleanup?.();
  ytdImmersivePlaybackCleanup = null;
  ytdImmersiveOverlay?.remove();
  ytdImmersiveOverlay = null;
  ytdImmersiveLastSegmentId = "";
  ytdImmersivePosition = null;
  ytdImmersiveSize = null;
});

// ============================================================
// INITIALIZATION
// ============================================================

/**
 * When the page loads, inject our Digest button and Note button.
 * We wait a bit for YouTube's UI to fully render.
 */
function init() {
  // Register the global "n" keyboard shortcut once
  if (!ytdNoteKeyboardListenerAdded) {
    document.addEventListener("keydown", handleNoteKeyboardShortcut);
    ytdNoteKeyboardListenerAdded = true;
  }

  // Try to inject the buttons immediately
  injectDigestButton();
  tryInjectNoteButton();

  // Also set up an observer to handle YouTube's dynamic content loading
  // (YouTube is an SPA, so elements appear/disappear as you navigate)
  setupButtonObserver();
  setupDigestButtonResizeListener();
}

/**
 * Attempts to inject the note button. If the player container isn't ready yet,
 * retry a few times with a short delay. YouTube renders the player asynchronously
 * after navigation, so a single immediate attempt can miss it.
 */
function tryInjectNoteButton() {
  if (!window.location.pathname.includes("/watch")) return;

  // Clear any existing retry so we don't stack timers
  if (ytdNoteButtonRetryTimer) {
    clearInterval(ytdNoteButtonRetryTimer);
    ytdNoteButtonRetryTimer = null;
  }

  let attempts = 0;
  const maxAttempts = 30; // ~3 seconds of retrying

  function attempt() {
    attempts++;
    const playerContainer = document.querySelector(
      "#movie_player.html5-video-player, #movie_player, .html5-video-player",
    );

    if (playerContainer) {
      injectNoteButton();
      if (ytdNoteButtonRetryTimer) {
        clearInterval(ytdNoteButtonRetryTimer);
        ytdNoteButtonRetryTimer = null;
      }
      return;
    }

    if (attempts >= maxAttempts) {
      debugLog(
        "[youtube-digest-reactor Content] Player container not found after retries, giving up",
      );
      if (ytdNoteButtonRetryTimer) {
        clearInterval(ytdNoteButtonRetryTimer);
        ytdNoteButtonRetryTimer = null;
      }
    }
  }

  attempt();
  if (!ytdNoteButton || !ytdNoteButton.isConnected) {
    ytdNoteButtonRetryTimer = setInterval(attempt, 100);
  }
}

// Run init when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

// ============================================================
// MESSAGE HANDLING
// ============================================================

/**
 * Listen for messages from the side panel or background script.
 * When they ask for video info, we read it from the page.
 * When they send key moments, we highlight them on the progress bar.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  debugLog("[youtube-digest-reactor Content] Received message:", message.action, message);

  if (message.action === "getVideoInfo") {
    // Read video title and channel name from the page
    const info = extractVideoInfo();
    debugLog("[youtube-digest-reactor Content] Returning video info:", info);
    sendResponse(info);
    return false; // Synchronous response
  }

  if (message.action === "highlightMoments") {
    // Key moment markers disabled — chapters are shown in the side panel only.
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "getCurrentTime") {
    // Return the current video playback time (used by auto-scroll)
    const video = document.querySelector("video.html5-main-video");
    sendResponse({
      currentTime: video ? Math.floor(video.currentTime) : 0,
      paused: video ? video.paused : true,
    });
    return false;
  }

  if (message.action === "seekTo") {
    // Jump the video to a specific timestamp
    debugLog("[youtube-digest-reactor Content] Seeking to:", message.seconds);
    seekToTimestamp(message.seconds);
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "setPracticePlayback") {
    setPracticePlayback(message);
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "setImmersiveSubtitles") {
    setImmersiveSubtitles(message);
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "showNoteSavedFeedback") {
    // Show brief feedback that note was saved
    showNoteSavedToast(message.note);
    sendResponse({ success: true });
    return false;
  }

  // Unknown action - still send a response to prevent hanging
  debugLog("[youtube-digest-reactor Content] Unknown action:", message.action);
  sendResponse({ success: false, error: "Unknown action" });
  return false;
});

// ============================================================
// PRACTICE PLAYBACK + IMMERSIVE SUBTITLES
// ============================================================

function getMainVideo() {
  return document.querySelector("video.html5-main-video") || document.querySelector("video");
}

function practiceTimeUpdate() {
  const video = ytdPracticeVideo;
  const range = ytdPracticePlayback;
  if (!video || !range) return;
  if (range.loop && video.currentTime >= range.end) {
    video.currentTime = range.start;
    video.play().catch(() => {});
  } else if (range.stopAtEnd && video.currentTime >= range.end) {
    range.stopAtEnd = false;
    video.pause();
  }
}

function setPracticePlayback(message) {
  const video = getMainVideo();
  if (!video) return;
  if (ytdPracticeVideo && ytdPracticeVideo !== video) {
    ytdPracticeVideo.removeEventListener("timeupdate", practiceTimeUpdate);
  }
  ytdPracticeVideo = video;
  ytdPracticePlayback = {
    start: Math.max(0, Number(message.start) || 0),
    end: Math.max(Number(message.start) + 0.3, Number(message.end) || Number(message.start) + 8),
    loop: Boolean(message.loop),
    stopAtEnd: Boolean(message.play) && !message.loop,
  };
  video.playbackRate = Math.min(2, Math.max(0.25, Number(message.playbackRate) || 1));
  video.addEventListener("timeupdate", practiceTimeUpdate);
  if (message.play) {
    video.currentTime = ytdPracticePlayback.start;
    video.play().catch(() => {});
  }
}

function findImmersiveSegment(time) {
  const segments = ytdImmersiveState?.segments || [];
  let active = null;
  for (let index = 0; index < segments.length; index += 1) {
    if (time >= Number(segments[index].start) && time < Number(segments[index + 1]?.start ?? Infinity)) {
      active = segments[index];
      break;
    }
  }
  return active;
}

function renderImmersiveSubtitle() {
  if (!ytdImmersiveOverlay || !ytdImmersiveState?.enabled) return;
  const video = getMainVideo();
  const segment = findImmersiveSegment(video?.currentTime || 0);
  const original = ytdImmersiveOverlay.querySelector(".ytd-immersive-original");
  const translation = ytdImmersiveOverlay.querySelector(".ytd-immersive-translation");
  if (!segment) {
    original.textContent = "";
    translation.textContent = "";
    return;
  }
  const translated = ytdImmersiveState.translations?.[segment.id] || "";
  const mode = ytdImmersiveState.mode;
  original.textContent = segment.text || "";
  original.hidden = mode === "zh";
  translation.textContent = translated || (mode !== "original" ? "中文翻译将在侧边栏加载后显示" : "");
  translation.hidden = mode === "original";
  ytdImmersiveOverlay.dataset.segmentId = segment.id;
  if (
    segment.id !== ytdImmersiveLastSegmentId &&
    mode !== "original"
  ) {
    ytdImmersiveLastSegmentId = segment.id;
    chrome.runtime
      .sendMessage({ action: "immersiveSegmentChanged", segmentId: segment.id })
      .catch(() => {});
  }
  updateImmersiveTypography(ytdImmersiveOverlay);
}

function immersiveModeButton(mode, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.dataset.mode = mode;
  button.setAttribute("aria-pressed", String(ytdImmersiveState?.mode === mode));
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    ytdImmersiveState.mode = mode;
    ytdImmersiveLastSegmentId = "";
    ytdImmersiveOverlay.querySelectorAll(".ytd-immersive-modes button").forEach((item) => {
      const isActive = item.dataset.mode === mode;
      item.setAttribute("aria-pressed", String(isActive));
      styleImmersiveModeButton(item, isActive);
    });
    renderImmersiveSubtitle();
    chrome.runtime.sendMessage({ action: "immersiveModeChanged", mode }).catch(() => {});
  });
  return button;
}

function styleImmersiveModeButton(button, isActive) {
  button.style.background = isActive ? "#c48695" : "rgba(16,16,18,.48)";
  button.style.borderColor = isActive ? "#c48695" : "rgba(255,255,255,.34)";
  button.style.color = "#fff";
}

function clampImmersiveValue(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeImmersivePosition(player, overlay) {
  const maxLeft = Math.max(0, player.clientWidth - overlay.offsetWidth);
  const maxTop = Math.max(0, player.clientHeight - overlay.offsetHeight);
  return {
    x: maxLeft > 0 ? clampImmersiveValue(parseFloat(overlay.style.left) || 0, 0, maxLeft) / maxLeft : 0.5,
    y: maxTop > 0 ? clampImmersiveValue(parseFloat(overlay.style.top) || 0, 0, maxTop) / maxTop : 0.82,
  };
}

function normalizeImmersiveSize(player, overlay) {
  return {
    width: player.clientWidth > 0 ? overlay.offsetWidth / player.clientWidth : 0.46,
    height: player.clientHeight > 0 ? overlay.offsetHeight / player.clientHeight : 0.28,
  };
}

function applyImmersiveSize(player, overlay, size) {
  if (!size) return;
  const minimumWidth = Math.min(280, Math.max(180, player.clientWidth - 8));
  const minimumHeight = Math.min(120, Math.max(90, player.clientHeight - 8));
  const maximumWidth = Math.max(minimumWidth, player.clientWidth - 8);
  const maximumHeight = Math.max(minimumHeight, player.clientHeight - 8);
  const width = clampImmersiveValue(
    player.clientWidth * Number(size.width || 0.46),
    minimumWidth,
    maximumWidth,
  );
  const height = clampImmersiveValue(
    player.clientHeight * Number(size.height || 0.28),
    minimumHeight,
    maximumHeight,
  );
  overlay.style.width = `${Math.round(width)}px`;
  overlay.style.height = `${Math.round(height)}px`;
  overlay.dataset.userSized = "true";
  ytdImmersiveSize = normalizeImmersiveSize(player, overlay);
}

function updateImmersiveTypography(overlay) {
  if (!overlay?.isConnected) return;
  const width = Math.max(280, overlay.clientWidth || 500);
  const height = Math.max(110, overlay.clientHeight || 170);
  const widthScale = clampImmersiveValue(width / 500, 0.72, 1.65);
  const heightScale = clampImmersiveValue(height / 180, 0.72, 1.55);
  const scale = Math.min(widthScale, heightScale);
  const originalSize = clampImmersiveValue(22 * scale, 16, 34);
  const translationSize = clampImmersiveValue(16 * scale, 12, 25);
  const controlSize = clampImmersiveValue(10 * Math.min(scale, 1.3), 9, 13);

  const original = overlay.querySelector(".ytd-immersive-original");
  const translation = overlay.querySelector(".ytd-immersive-translation");
  if (original) original.style.fontSize = `${originalSize.toFixed(1)}px`;
  if (translation) translation.style.fontSize = `${translationSize.toFixed(1)}px`;
  overlay.querySelectorAll(".ytd-immersive-modes button").forEach((button) => {
    button.style.fontSize = `${controlSize.toFixed(1)}px`;
  });
  const practiceButton = overlay.querySelector(".ytd-immersive-practice");
  if (practiceButton) practiceButton.style.fontSize = `${controlSize.toFixed(1)}px`;
}

function setImmersiveOverlayCompact(player, overlay, compact) {
  if (!player?.isConnected || !overlay?.isConnected) return;
  const nextCompact = Boolean(compact);
  if ((overlay.dataset.compact === "true") === nextCompact) return;
  const toolbar = overlay.querySelector(".ytd-immersive-toolbar");
  const handles = overlay.querySelectorAll(".ytd-immersive-resize-handle");
  // Lock the current rendered height before hiding the toolbar. This keeps the
  // user's subtitle window and typography identical in both playback states.
  if (nextCompact && !overlay.style.height) {
    overlay.style.height = `${Math.round(overlay.getBoundingClientRect().height)}px`;
  }
  overlay.dataset.compact = String(nextCompact);
  if (toolbar) toolbar.hidden = nextCompact;
  handles.forEach((handle) => { handle.hidden = nextCompact; });
}

function bindImmersivePlaybackVisibility(player, overlay) {
  ytdImmersivePlaybackCleanup?.();
  const video = getMainVideo();
  if (!video) return;
  let hovered = false;
  const sync = () => {
    const shouldCompact = !video.paused && !video.ended && !hovered;
    setImmersiveOverlayCompact(player, overlay, shouldCompact);
  };
  const enter = () => { hovered = true; sync(); };
  const leave = () => { hovered = false; sync(); };
  overlay.addEventListener("pointerenter", enter);
  overlay.addEventListener("pointerleave", leave);
  video.addEventListener("play", sync);
  video.addEventListener("pause", sync);
  video.addEventListener("ended", sync);
  ytdImmersivePlaybackCleanup = () => {
    overlay.removeEventListener("pointerenter", enter);
    overlay.removeEventListener("pointerleave", leave);
    video.removeEventListener("play", sync);
    video.removeEventListener("pause", sync);
    video.removeEventListener("ended", sync);
  };
  sync();
}

function placeImmersiveOverlay(player, overlay, position = ytdImmersivePosition) {
  if (!player?.isConnected || !overlay?.isConnected) return;
  const maxLeft = Math.max(0, player.clientWidth - overlay.offsetWidth);
  const maxTop = Math.max(0, player.clientHeight - overlay.offsetHeight);
  const x = clampImmersiveValue(Number(position?.x ?? 0.5), 0, 1);
  const y = clampImmersiveValue(Number(position?.y ?? 0.88), 0, 1);
  overlay.style.left = `${Math.round(maxLeft * x)}px`;
  overlay.style.top = `${Math.round(maxTop * y)}px`;
  ytdImmersivePosition = { x, y };
}

function saveImmersivePosition(player, overlay) {
  if (!ytdImmersiveState?.videoId) return;
  ytdImmersivePosition = normalizeImmersivePosition(player, overlay);
  ytdImmersiveSize = normalizeImmersiveSize(player, overlay);
  chrome.runtime
    .sendMessage({
      action: "saveImmersivePosition",
      videoId: ytdImmersiveState.videoId,
      position: ytdImmersivePosition,
      size: ytdImmersiveSize,
    })
    .catch(() => {});
}

function loadImmersivePosition(player, overlay, videoId) {
  ytdImmersivePosition = null;
  ytdImmersiveSize = null;
  placeImmersiveOverlay(player, overlay);
  if (!videoId) return;
  chrome.runtime
    .sendMessage({ action: "getImmersivePosition", videoId })
    .then((response) => {
      if (
        !overlay.isConnected ||
        ytdImmersiveState?.videoId !== videoId ||
        overlay.dataset.dragging === "true" ||
        overlay.dataset.resizing === "true" ||
        (!response?.position && !response?.size)
      ) {
        return;
      }
      if (response.size) {
        applyImmersiveSize(player, overlay, response.size);
        updateImmersiveTypography(overlay);
      }
      if (response.position) {
        ytdImmersivePosition = response.position;
        placeImmersiveOverlay(player, overlay, response.position);
      }
    })
    .catch(() => {});
}

function makeImmersiveOverlayDraggable(player, overlay, dragHandle) {
  let drag = null;

  const finishDrag = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragHandle.style.cursor = "grab";
    overlay.dataset.dragging = "false";
    dragHandle.releasePointerCapture?.(event.pointerId);
    drag = null;
    saveImmersivePosition(player, overlay);
    event.preventDefault();
    event.stopPropagation();
  };

  dragHandle.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const overlayRect = overlay.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - overlayRect.left,
      offsetY: event.clientY - overlayRect.top,
    };
    dragHandle.setPointerCapture?.(event.pointerId);
    dragHandle.style.cursor = "grabbing";
    overlay.dataset.dragging = "true";
    event.preventDefault();
    event.stopPropagation();
  });

  dragHandle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const playerRect = player.getBoundingClientRect();
    const maxLeft = Math.max(0, player.clientWidth - overlay.offsetWidth);
    const maxTop = Math.max(0, player.clientHeight - overlay.offsetHeight);
    const left = clampImmersiveValue(event.clientX - playerRect.left - drag.offsetX, 0, maxLeft);
    const top = clampImmersiveValue(event.clientY - playerRect.top - drag.offsetY, 0, maxTop);
    overlay.style.left = `${Math.round(left)}px`;
    overlay.style.top = `${Math.round(top)}px`;
    event.preventDefault();
    event.stopPropagation();
  });

  dragHandle.addEventListener("pointerup", finishDrag);
  dragHandle.addEventListener("pointercancel", finishDrag);
}

function makeImmersiveOverlayResizable(player, overlay) {
  const directions = ["n", "e", "s", "w", "ne", "se", "sw", "nw"];
  const cursorByDirection = {
    n: "ns-resize",
    s: "ns-resize",
    e: "ew-resize",
    w: "ew-resize",
    ne: "nesw-resize",
    sw: "nesw-resize",
    nw: "nwse-resize",
    se: "nwse-resize",
  };
  let resize = null;

  const finishResize = (event) => {
    if (!resize || event.pointerId !== resize.pointerId) return;
    resize.handle.releasePointerCapture?.(event.pointerId);
    overlay.dataset.resizing = "false";
    ytdImmersiveSize = normalizeImmersiveSize(player, overlay);
    ytdImmersivePosition = normalizeImmersivePosition(player, overlay);
    updateImmersiveTypography(overlay);
    saveImmersivePosition(player, overlay);
    resize = null;
    event.preventDefault();
    event.stopPropagation();
  };

  for (const direction of directions) {
    const handle = document.createElement("div");
    handle.className = `ytd-immersive-resize-handle ytd-immersive-resize-${direction}`;
    handle.dataset.direction = direction;
    handle.setAttribute("aria-hidden", "true");
    handle.style.cssText = `position:absolute;z-index:4;touch-action:none;cursor:${cursorByDirection[direction]};`;

    const horizontal = direction === "n" || direction === "s";
    const vertical = direction === "e" || direction === "w";
    if (horizontal) {
      handle.style.left = "10px";
      handle.style.right = "10px";
      handle.style.height = "10px";
      handle.style[direction === "n" ? "top" : "bottom"] = "-5px";
    } else if (vertical) {
      handle.style.top = "10px";
      handle.style.bottom = "10px";
      handle.style.width = "10px";
      handle.style[direction === "w" ? "left" : "right"] = "-5px";
    } else {
      handle.style.width = "16px";
      handle.style.height = "16px";
      handle.style[direction.includes("n") ? "top" : "bottom"] = "-6px";
      handle.style[direction.includes("w") ? "left" : "right"] = "-6px";
      handle.style[direction.includes("n") ? "borderTop" : "borderBottom"] =
        "2px solid rgba(255,255,255,.58)";
      handle.style[direction.includes("w") ? "borderLeft" : "borderRight"] =
        "2px solid rgba(255,255,255,.58)";
    }

    handle.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const rect = overlay.getBoundingClientRect();
      const playerRect = player.getBoundingClientRect();
      resize = {
        pointerId: event.pointerId,
        handle,
        direction,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: rect.left - playerRect.left,
        startTop: rect.top - playerRect.top,
        startWidth: rect.width,
        startHeight: rect.height,
      };
      overlay.dataset.resizing = "true";
      overlay.dataset.userSized = "true";
      handle.setPointerCapture?.(event.pointerId);
      event.preventDefault();
      event.stopPropagation();
    });

    handle.addEventListener("pointermove", (event) => {
      if (!resize || event.pointerId !== resize.pointerId) return;
      const deltaX = event.clientX - resize.startX;
      const deltaY = event.clientY - resize.startY;
      const minimumWidth = Math.min(280, Math.max(180, player.clientWidth - 8));
      const minimumHeight = Math.min(120, Math.max(90, player.clientHeight - 8));
      let left = resize.startLeft;
      let top = resize.startTop;
      let width = resize.startWidth;
      let height = resize.startHeight;

      if (resize.direction.includes("e")) width += deltaX;
      if (resize.direction.includes("s")) height += deltaY;
      if (resize.direction.includes("w")) {
        width -= deltaX;
        left += deltaX;
      }
      if (resize.direction.includes("n")) {
        height -= deltaY;
        top += deltaY;
      }

      if (width < minimumWidth) {
        if (resize.direction.includes("w")) left -= minimumWidth - width;
        width = minimumWidth;
      }
      if (height < minimumHeight) {
        if (resize.direction.includes("n")) top -= minimumHeight - height;
        height = minimumHeight;
      }
      left = clampImmersiveValue(left, 0, Math.max(0, player.clientWidth - minimumWidth));
      top = clampImmersiveValue(top, 0, Math.max(0, player.clientHeight - minimumHeight));
      width = clampImmersiveValue(width, minimumWidth, player.clientWidth - left);
      height = clampImmersiveValue(height, minimumHeight, player.clientHeight - top);

      overlay.style.left = `${Math.round(left)}px`;
      overlay.style.top = `${Math.round(top)}px`;
      overlay.style.width = `${Math.round(width)}px`;
      overlay.style.height = `${Math.round(height)}px`;
      updateImmersiveTypography(overlay);
      event.preventDefault();
      event.stopPropagation();
    });

    handle.addEventListener("pointerup", finishResize);
    handle.addEventListener("pointercancel", finishResize);
    overlay.appendChild(handle);
  }
}

function createImmersiveOverlay(player) {
  if (window.getComputedStyle(player).position === "static") {
    player.style.position = "relative";
  }
  const overlay = document.createElement("div");
  overlay.id = "ytd-digest-immersive-subtitles";
  overlay.dataset.dragging = "false";
  overlay.dataset.resizing = "false";
  overlay.dataset.userSized = "false";
  overlay.dataset.compact = "false";
  overlay.style.cssText = "position:absolute;left:0;top:0;z-index:70;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;width:clamp(320px,52%,620px);min-width:min(280px,calc(100% - 8px));min-height:min(120px,calc(100% - 8px));max-width:calc(100% - 8px);max-height:calc(100% - 8px);padding:7px 11px 9px;overflow:hidden;border:1px solid rgba(255,255,255,.3);border-radius:9px;background:rgba(18,18,20,.68);color:#fff;text-align:center;font-family:Roboto,Arial,sans-serif;box-shadow:0 5px 18px rgba(0,0,0,.28);pointer-events:auto;touch-action:none;user-select:none;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);";

  const toolbar = document.createElement("div");
  toolbar.className = "ytd-immersive-toolbar";
  toolbar.style.cssText = "position:relative;display:flex;flex:0 0 auto;align-items:center;justify-content:center;min-height:22px;margin-bottom:4px;";
  const dragHandle = document.createElement("div");
  dragHandle.className = "ytd-immersive-drag-handle";
  dragHandle.title = "Drag subtitles";
  dragHandle.setAttribute("aria-label", "Drag subtitles");
  dragHandle.innerHTML = "<span aria-hidden=\"true\">⠿</span> Move";
  dragHandle.style.cssText = "position:absolute;left:0;top:50%;display:inline-flex;align-items:center;gap:3px;transform:translateY(-50%);padding:3px 4px;color:rgba(255,255,255,.72);cursor:grab;font-size:9px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;touch-action:none;";
  const controls = document.createElement("div");
  controls.className = "ytd-immersive-modes";
  controls.style.cssText = "display:flex;justify-content:center;gap:4px;";
  [
    ["original", "English"],
    ["zh", "中文"],
    ["bilingual", "双语"],
  ].forEach(([mode, label]) => {
    const button = immersiveModeButton(mode, label);
    button.style.cssText = "padding:2px 7px;border:1px solid rgba(255,255,255,.34);border-radius:999px;background:rgba(16,16,18,.48);color:#fff;cursor:pointer;font-size:10px;";
    styleImmersiveModeButton(button, ytdImmersiveState?.mode === mode);
    controls.appendChild(button);
  });
  const actions = document.createElement("div");
  actions.className = "ytd-immersive-actions";
  actions.style.cssText = "display:flex;align-items:center;gap:4px;margin-left:12px;";
  const practise = document.createElement("button");
  practise.type = "button";
  practise.className = "ytd-immersive-practice";
  practise.textContent = "Practice";
  practise.style.cssText = "padding:2px 8px;border:1px solid rgba(196,134,149,.88);border-radius:999px;background:rgba(196,134,149,.9);color:#fff;cursor:pointer;font-size:10px;font-weight:650;";
  practise.addEventListener("click", (event) => {
    event.stopPropagation();
    const segment = findImmersiveSegment(getMainVideo()?.currentTime || 0);
    if (!segment) return;
    chrome.runtime.sendMessage({ action: "openSidePanel" }).catch(() => {});
    setTimeout(() => chrome.runtime.sendMessage({ action: "practiceSubtitleSelected", start: segment.start, text: segment.text }).catch(() => {}), 350);
  });
  actions.append(practise);
  const original = document.createElement("div");
  original.className = "ytd-immersive-original";
  original.style.cssText = "color:#fff;font-size:22px;font-weight:650;line-height:1.25;overflow-wrap:anywhere;text-shadow:0 2px 4px rgba(0,0,0,.9);";
  const translation = document.createElement("div");
  translation.className = "ytd-immersive-translation";
  translation.style.cssText = "margin-top:3px;color:rgba(255,255,255,.9);font-size:16px;font-weight:500;line-height:1.25;overflow-wrap:anywhere;text-shadow:0 2px 4px rgba(0,0,0,.9);";
  toolbar.append(dragHandle, controls, actions);
  overlay.append(toolbar, original, translation);
  player.appendChild(overlay);
  makeImmersiveOverlayDraggable(player, overlay, dragHandle);
  makeImmersiveOverlayResizable(player, overlay);
  bindImmersivePlaybackVisibility(player, overlay);
  updateImmersiveTypography(overlay);
  ytdImmersiveResizeObserver?.disconnect();
  ytdImmersiveResizeObserver = new ResizeObserver(() => {
    updateImmersiveTypography(overlay);
    if (
      overlay.dataset.dragging !== "true" &&
      overlay.dataset.resizing !== "true"
    ) {
      placeImmersiveOverlay(player, overlay);
    }
  });
  ytdImmersiveResizeObserver.observe(player);
  ytdImmersiveResizeObserver.observe(overlay);
  return overlay;
}

function setImmersiveSubtitles(message) {
  if (!message.enabled) {
    ytdImmersiveState = null;
    ytdImmersiveResizeObserver?.disconnect();
    ytdImmersiveResizeObserver = null;
    ytdImmersivePlaybackCleanup?.();
    ytdImmersivePlaybackCleanup = null;
    ytdImmersiveOverlay?.remove();
    ytdImmersiveOverlay = null;
    ytdImmersiveLastSegmentId = "";
    ytdImmersivePosition = null;
    ytdImmersiveSize = null;
    return;
  }
  const previousVideoId = ytdImmersiveState?.videoId || "";
  ytdImmersiveState = {
    enabled: true,
    mode: ["original", "zh", "bilingual"].includes(message.mode) ? message.mode : "original",
    videoId: message.videoId || "",
    segments: Array.isArray(message.segments) ? message.segments : [],
    translations: message.translations || {},
  };
  ytdImmersiveLastSegmentId = "";
  const player = document.querySelector("#movie_player.html5-video-player, #movie_player, .html5-video-player");
  if (!player) return;
  const overlayWasCreated = !ytdImmersiveOverlay?.isConnected;
  if (overlayWasCreated) ytdImmersiveOverlay = createImmersiveOverlay(player);
  if (overlayWasCreated || previousVideoId !== ytdImmersiveState.videoId) {
    loadImmersivePosition(player, ytdImmersiveOverlay, ytdImmersiveState.videoId);
  }
  ytdImmersiveOverlay
    .querySelectorAll(".ytd-immersive-modes button")
    .forEach((button) => {
      const isActive = button.dataset.mode === ytdImmersiveState.mode;
      button.setAttribute("aria-pressed", String(isActive));
      styleImmersiveModeButton(button, isActive);
    });
  const video = getMainVideo();
  video?.removeEventListener("timeupdate", renderImmersiveSubtitle);
  video?.addEventListener("timeupdate", renderImmersiveSubtitle);
  renderImmersiveSubtitle();
}

// ============================================================
// DIGEST BUTTON INJECTION
// ============================================================

/**
 * Injects a "Digest" button into YouTube's action bar.
 * The button appears next to Share, Save, etc. below the video.
 *
 * When clicked, it opens the youtube-digest-reactor side panel.
 */
function isVisibleDigestHost(element) {
  if (!element || !element.isConnected) return false;

  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

/**
 * YouTube keeps hidden copies of its responsive action toolbar in the DOM.
 * querySelector() can return one of those 0x0 copies before the toolbar the
 * viewer can actually see, so inspect every candidate and resolve the native
 * button group inside the visible action row for the current video.
 */
function findDigestButtonHost() {
  const primaryActionRows = Array.from(
    document.querySelectorAll("ytd-watch-metadata #actions-inner"),
  );

  for (const actionRow of primaryActionRows) {
    if (!isVisibleDigestHost(actionRow)) continue;

    const visibleButtonGroup = Array.from(
      actionRow.querySelectorAll("#top-level-buttons-computed"),
    ).find(isVisibleDigestHost);
    if (visibleButtonGroup) return visibleButtonGroup;
  }

  const fallbackCandidates = Array.from(
    document.querySelectorAll(
      "ytd-watch-metadata #actions #top-level-buttons-computed, " +
        "ytd-watch-metadata #top-level-buttons-computed, " +
        "#primary #actions #top-level-buttons-computed",
    ),
  );

  return (
    fallbackCandidates.find(
      (candidate) =>
        isVisibleDigestHost(candidate) &&
        (candidate.closest("ytd-watch-metadata") ||
          candidate.closest("#primary")),
    ) || null
  );
}

function createDigestButton() {
  const digestButton = document.createElement("button");
  digestButton.id = "ytd-digest-button";
  digestButton.type = "button";
  digestButton.setAttribute("aria-label", "Open youtube-digest-reactor");
  digestButton.innerHTML = `<span class="ytd-digest-label">Digest</span>`;

  // Style the button — rounded pill in our terracotta accent, sized to sit
  // comfortably among YouTube's native action buttons.
  digestButton.style.cssText = `
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0 18px;
    height: 36px;
    border: none;
    border-radius: 18px;
    background: #c48695;
    color: white;
    font-family: "Roboto", "Arial", sans-serif;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    margin-right: 8px;
    transition: background 0.2s, transform 0.1s;
    flex: 0 0 auto;
    align-self: center;
    width: max-content;
    min-width: max-content;
    max-width: max-content;
    white-space: nowrap;
  `;

  // Hover effects
  digestButton.addEventListener("mouseenter", () => {
    digestButton.style.background = "#ae6f7f";
    digestButton.style.transform = "scale(1.02)";
  });

  digestButton.addEventListener("mouseleave", () => {
    digestButton.style.background = "#c48695";
    digestButton.style.transform = "scale(1)";
  });

  // Click handler — open the side panel
  digestButton.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    debugLog("[youtube-digest-reactor] Digest button clicked");

    ytdDigestClicksForVideo += 1;

    // The first click opens the learning panel. A later click on the same
    // video asks the panel to restore/show the immersive subtitle window.
    try {
      const result = await chrome.runtime.sendMessage({
        action: "openSidePanel",
      });
      debugLog("[youtube-digest-reactor] openSidePanel response:", result);
      if (ytdDigestClicksForVideo > 1) {
        setTimeout(() => {
          chrome.runtime
            .sendMessage({ action: "digestShowImmersiveRequested" })
            .catch(() => {});
        }, 300);
      }
    } catch (err) {
      console.error("[youtube-digest-reactor] Failed to open side panel:", err);
    }
  });

  ytdDigestButton = digestButton;
  return digestButton;
}

/**
 * Reconciles the Digest button with YouTube's currently visible action row.
 * This is intentionally idempotent because YouTube rebuilds its watch page
 * during navigation and at responsive breakpoints.
 */
function injectDigestButton() {
  const existingButtons = Array.from(
    document.querySelectorAll("#ytd-digest-button"),
  );

  if (!window.location.pathname.includes("/watch")) {
    existingButtons.forEach((button) => button.remove());
    ytdDigestButton = null;
    return false;
  }

  const actionsContainer = findDigestButtonHost();
  if (!actionsContainer) {
    debugLog("[youtube-digest-reactor Content] Visible actions container not found yet");
    return false;
  }

  let digestButton = existingButtons.find(
    (button) => button === ytdDigestButton,
  );

  if (!digestButton) {
    existingButtons.forEach((button) => button.remove());
    existingButtons.length = 0;
    digestButton = createDigestButton();
  }

  existingButtons.forEach((button) => {
    if (button !== digestButton) button.remove();
  });

  if (digestButton.parentElement !== actionsContainer) {
    // YouTube turns #actions-inner into a vertical flex column at narrow
    // breakpoints. A direct child there stretches into a full-width second
    // row, so keep Digest inside the native horizontal button group and
    // prepend it to preserve visibility when space is limited.
    actionsContainer.insertBefore(digestButton, actionsContainer.firstChild);
  }

  debugLog("[youtube-digest-reactor Content] Digest button reconciled");
  return true;
}

function scheduleDigestButtonReconciliation(delay = 80) {
  if (digestButtonReconcileTimer) {
    clearTimeout(digestButtonReconcileTimer);
  }

  digestButtonReconcileTimer = setTimeout(() => {
    digestButtonReconcileTimer = null;
    injectDigestButton();
  }, delay);
}

function setupDigestButtonResizeListener() {
  if (digestButtonResizeListenerAdded) return;

  window.addEventListener("resize", () => {
    scheduleDigestButtonReconciliation(120);
  });
  digestButtonResizeListenerAdded = true;
}

/**
 * Sets up a MutationObserver to watch for YouTube's dynamic content changes.
 * When the action buttons container appears (after navigation), we inject our button.
 */
function setupButtonObserver() {
  if (digestButtonObserver) return;

  digestButtonObserver = new MutationObserver(() => {
    // Check if we need to inject the buttons
    if (window.location.pathname.includes("/watch")) {
      scheduleDigestButtonReconciliation();
      if (!ytdNoteButton || !ytdNoteButton.isConnected) {
        tryInjectNoteButton();
      }
    }
  });

  // Watch the entire body for changes (YouTube rebuilds large chunks of the DOM)
  digestButtonObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// ============================================================
// NOTE BUTTON (Overlay on Video Player)
// ============================================================

/**
 * Injects a "Note" button overlay on top of the YouTube video player.
 * The button appears when the mouse enters or moves over the player and hides
 * after the cursor stays still for more than 2 seconds or leaves the player.
 */
function injectNoteButton() {
  // Don't inject if we're not on a video page
  if (!window.location.pathname.includes("/watch")) return;

  // Don't inject if button already exists and is properly tracked.
  // If a stale button exists (e.g., from a previous content-script instance),
  // remove it and re-inject so event listeners are attached to the live one.
  const existingButton = document.getElementById("ytd-note-button");
  if (existingButton) {
    if (ytdNoteButton === existingButton && existingButton.isConnected) {
      return; // already injected and connected
    }
    existingButton.remove();
  }

  // Find the video player container. YouTube rebuilds this dynamically, so
  // we try the most common selectors.
  const playerContainer = document.querySelector(
    "#movie_player.html5-video-player, " +
      "#movie_player, " +
      ".html5-video-player",
  );

  if (!playerContainer) {
    debugLog(
      "[youtube-digest-reactor Content] Player container not found yet, will retry",
    );
    return;
  }

  // Ensure the player container has relative positioning for absolute children
  if (
    window.getComputedStyle(playerContainer).position === "static" ||
    !playerContainer.style.position
  ) {
    playerContainer.style.position = "relative";
  }

  debugLog("[youtube-digest-reactor Content] Injecting note button");

  // Create the note button — a soft rounded pill that floats over the player
  const noteButton = document.createElement("button");
  noteButton.id = "ytd-note-button";
  noteButton.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="margin-right: 7px;">
      <path d="M12 20h9"></path>
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
    </svg>
    <span>Note</span>
  `;

  // Soft rounded pill in the terracotta accent, with a gentle shadow.
  // Start hidden; visibility is controlled by mouse activity.
  noteButton.style.cssText = `
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 9999;
    display: flex;
    align-items: center;
    padding: 9px 16px;
    background: #c48695;
    color: white;
    border: none;
    border-radius: 999px;
    font-family: system-ui, -apple-system, "Roboto", sans-serif;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.2px;
    cursor: pointer;
    transition: opacity 0.18s ease, transform 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
    opacity: 0;
    pointer-events: none;
    box-shadow: 0 4px 14px rgba(0,0,0,0.3);
  `;

  ytdNoteButton = noteButton;

  // Show button when mouse enters or moves over the player.
  // Hide after 2 seconds of idle or when the mouse leaves.
  playerContainer.addEventListener("mouseenter", () => {
    showNoteButton();
    resetNoteButtonTimer();
  });

  playerContainer.addEventListener("mousemove", () => {
    showNoteButton();
    resetNoteButtonTimer();
  });

  playerContainer.addEventListener("mouseleave", () => {
    clearTimeout(ytdNoteButtonTimer);
    ytdNoteButtonTimer = null;
    hideNoteButton();
  });

  // Hover effect — lift slightly
  noteButton.addEventListener("mouseenter", () => {
    noteButton.style.background = "#ae6f7f";
    noteButton.style.boxShadow = "0 6px 18px rgba(0,0,0,0.35)";
    noteButton.style.transform = "translateY(-1px)";
  });

  noteButton.addEventListener("mouseleave", () => {
    noteButton.style.background = "#c48695";
    noteButton.style.boxShadow = "0 4px 14px rgba(0,0,0,0.3)";
    noteButton.style.transform = "translateY(0)";
  });

  // Click handler — save the current moment as a note
  noteButton.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    await saveCurrentNote();
  });

  playerContainer.appendChild(noteButton);

  debugLog("[youtube-digest-reactor Content] Note button injected");
}

function showNoteButton() {
  if (!ytdNoteButton) return;
  ytdNoteButton.style.opacity = "1";
  ytdNoteButton.style.pointerEvents = "auto";
}

function hideNoteButton() {
  if (!ytdNoteButton) return;
  ytdNoteButton.style.opacity = "0";
  ytdNoteButton.style.pointerEvents = "none";
}

function resetNoteButtonTimer() {
  clearTimeout(ytdNoteButtonTimer);
  ytdNoteButtonTimer = setTimeout(() => {
    hideNoteButton();
  }, 2000);
}

/**
 * Handles the "n" keyboard shortcut for saving a note.
 * Only triggers on YouTube watch pages and when the user is not typing
 * in an input field.
 */
function handleNoteKeyboardShortcut(e) {
  if (!window.location.pathname.includes("/watch")) return;
  if (e.key !== "n" && e.key !== "N") return;

  // Ignore if the user is typing in an input/textarea/contenteditable
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.isContentEditable)
  ) {
    return;
  }

  // Prevent YouTube's own "n" shortcut (e.g. next video in playlist)
  e.preventDefault();
  e.stopPropagation();

  // Show brief visual feedback on the button, then save
  showNoteButton();
  resetNoteButtonTimer();
  saveCurrentNote();
}

/**
 * Captures the current timestamp and saves it as a note.
 */
async function saveCurrentNote() {
  debugLog("[youtube-digest-reactor] Saving note");

  const video = document.querySelector("video.html5-main-video");
  if (!video) {
    console.error("[youtube-digest-reactor] No video element found");
    return;
  }

  // Go back 3 seconds to capture what was just said (user reacts after hearing it)
  const currentTime = Math.max(0, Math.floor(video.currentTime) - 3);
  const videoInfo = extractVideoInfo();
  const videoId = new URLSearchParams(window.location.search).get("v");

  const noteButton = ytdNoteButton;
  const originalContent = noteButton ? noteButton.innerHTML : "";

  if (noteButton) {
    noteButton.innerHTML =
      '<span style="letter-spacing: 0.2px;">SAVING...</span>';
    noteButton.style.pointerEvents = "none";
  }

  try {
    const result = await chrome.runtime.sendMessage({
      action: "saveNote",
      videoId: videoId,
      timestamp: currentTime,
      videoTitle: videoInfo.title,
      channelName: videoInfo.channelName,
    });

    if (result.success) {
      if (noteButton) {
        noteButton.innerHTML =
          '<span style="letter-spacing: 0.2px;">SAVED</span>';
        noteButton.style.background = "#927980";
      }
      showNoteSavedToast(result.note);
    } else {
      if (noteButton) {
        noteButton.innerHTML =
          '<span style="letter-spacing: 0.2px;">ERROR</span>';
      }
      console.error("[youtube-digest-reactor] Save note error:", result.error);
    }
  } catch (err) {
    if (noteButton) {
      noteButton.innerHTML =
        '<span style="letter-spacing: 0.2px;">ERROR</span>';
    }
    console.error("[youtube-digest-reactor] Save note exception:", err);
  }

  setTimeout(() => {
    if (noteButton) {
      noteButton.innerHTML = originalContent;
      noteButton.style.background = "#c48695";
      noteButton.style.pointerEvents = "auto";
    }
  }, 2000);
}

/**
 * Shows a toast notification when a note is saved.
 */
function showNoteSavedToast(note) {
  // Remove existing toast
  const existing = document.getElementById("ytd-note-toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.id = "ytd-note-toast";
  toast.innerHTML = `
    <div style="font-weight: 700; margin-bottom: 6px; color: #b17483;">Note saved</div>
    <div style="font-size: 12px; color: #75676b; margin-bottom: 8px;">${escapeHtmlForContent(note.timestamp)} — ${escapeHtmlForContent(note.videoTitle)}</div>
    <div style="font-size: 13px; line-height: 1.55; color: #2d282a;">"${escapeHtmlForContent(note.text)}"</div>
    <div style="margin-top: 10px; font-size: 11px;">
      <a href="${escapeHtmlForContent(note.timestampedUrl)}" style="color: #b17483; font-weight: 600; text-decoration: none;">Copy link</a>
    </div>
  `;

  toast.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    z-index: 999999;
    background: #ffffff;
    border: 1px solid #eadde0;
    border-radius: 14px;
    padding: 16px 20px;
    max-width: 350px;
    box-shadow: 0 12px 32px rgba(69, 42, 50, 0.2);
    font-family: system-ui, -apple-system, "Roboto", sans-serif;
    animation: ytdSlideIn 0.3s ease;
  `;

  // Add animation keyframes
  const style = document.createElement("style");
  style.textContent = `
    @keyframes ytdSlideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;
  document.head.appendChild(style);

  // Copy link handler
  toast.querySelector("a").addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(note.timestampedUrl);
      e.target.textContent = "Copied";
    } catch (err) {
      console.error("Copy failed:", err);
    }
  });

  document.body.appendChild(toast);

  // Auto-dismiss after 5 seconds
  setTimeout(() => {
    toast.style.animation = "ytdSlideIn 0.3s ease reverse";
    setTimeout(() => toast.remove(), 300);
  }, 5000);
}

// ============================================================
// VIDEO INFO EXTRACTION
// ============================================================

/**
 * Reads the video title, channel name, and description directly from YouTube's page.
 * These are just sitting in the HTML — we grab them from the DOM elements.
 */
function extractVideoInfo() {
  // The video title is in an h1 element inside the #title container
  const titleElement = document.querySelector(
    "h1.ytd-watch-metadata yt-formatted-string, #title h1 yt-formatted-string",
  );

  // The channel name is in the channel info section
  const channelElement = document.querySelector(
    "#channel-name yt-formatted-string a, ytd-channel-name yt-formatted-string a",
  );

  // Video duration from the video element
  const videoElement = document.querySelector("video.html5-main-video");

  // Video description — YouTube has this in a few possible places
  const descriptionElement = document.querySelector(
    "#description-inner, " +
      "ytd-watch-metadata #description yt-attributed-string, " +
      "#description yt-formatted-string, " +
      "ytd-expander#description yt-attributed-string",
  );

  return {
    title: titleElement?.textContent?.trim() || "",
    channelName: channelElement?.textContent?.trim() || "",
    duration: videoElement?.duration || 0,
    description: descriptionElement?.textContent?.trim() || "",
  };
}

// ============================================================
// PROGRESS BAR KEY MOMENTS
// ============================================================

/**
 * Adds colored marker dots to YouTube's video progress bar
 * at the positions of key moments identified by the AI provider.
 *
 * How it works:
 * - YouTube's progress bar is a <div> element with a known class
 * - We calculate each moment's position as a percentage of total duration
 * - We inject small colored <div> elements at those positions
 * - The markers are absolutely positioned on top of the progress bar
 *
 * This is a "bonus feature" — it gives you a visual preview
 * of where the good stuff is in the video.
 */
function highlightKeyMoments(moments, videoDuration) {
  // Disabled: no timeline markers. Chapters live only in the side panel.
  return;
}

// ============================================================
// SEEK TO TIMESTAMP
// ============================================================

/**
 * Jumps the YouTube video to a specific timestamp (in seconds).
 * This is called when the user clicks a timestamp in the side panel.
 *
 * We simply set the video element's .currentTime property,
 * which is the standard HTML5 way to seek in a video.
 */
function seekToTimestamp(seconds) {
  const video = document.querySelector("video.html5-main-video");
  if (!video) {
    console.error("[youtube-digest-reactor Content] No video element found for seek");
    return;
  }

  debugLog("[youtube-digest-reactor Content] Seeking to:", seconds);
  video.currentTime = seconds;
  // Also play the video if it's paused
  if (video.paused) {
    video.play().catch(() => {}); // Ignore autoplay errors
  }
}

function escapeHtmlForContent(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

// ============================================================
// PAGE NAVIGATION DETECTION
// ============================================================

/**
 * YouTube is a "Single Page Application" (SPA). This means when you
 * click on a new video, the page doesn't fully reload — YouTube
 * dynamically swaps out the content. So our content script stays alive
 * but needs to detect when the video changes.
 *
 * We watch for URL changes using the `yt-navigate-finish` event,
 * which YouTube fires after navigation completes. When that happens,
 * we clean up old markers and re-inject the button.
 */
document.addEventListener("yt-navigate-finish", () => {
  // Clean up old key moment markers when navigating to a new video
  const existingMarkers = document.querySelectorAll(".ytd-key-moment-markers");
  existingMarkers.forEach((m) => m.remove());

  // Remove old buttons (they will be re-injected for the new video)
  document
    .querySelectorAll("#ytd-digest-button")
    .forEach((button) => button.remove());
  ytdDigestButton = null;
  if (digestButtonReconcileTimer) {
    clearTimeout(digestButtonReconcileTimer);
    digestButtonReconcileTimer = null;
  }

  const existingNoteButton = document.getElementById("ytd-note-button");
  if (existingNoteButton) existingNoteButton.remove();

  // Reset note button state
  ytdNoteButton = null;
  clearTimeout(ytdNoteButtonTimer);
  ytdNoteButtonTimer = null;
  if (ytdNoteButtonRetryTimer) {
    clearInterval(ytdNoteButtonRetryTimer);
    ytdNoteButtonRetryTimer = null;
  }

  // Remove any toasts
  const existingToast = document.getElementById("ytd-note-toast");
  if (existingToast) existingToast.remove();

  // Re-inject buttons for the new video (with a small delay for YouTube to render)
  setTimeout(() => {
    scheduleDigestButtonReconciliation(0);
    tryInjectNoteButton();
  }, 500);
});
