const allowButton = document.getElementById("allowMicrophoneBtn");
const settingsButton = document.getElementById("openMicrophoneSettingsBtn");
const statusText = document.getElementById("microphonePermissionStatus");

async function currentPermissionState() {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state;
  } catch {
    return "unknown";
  }
}

async function closePermissionWindow() {
  try {
    const currentWindow = await chrome.windows.getCurrent();
    await chrome.windows.remove(currentWindow.id);
  } catch {
    window.close();
  }
}

async function reportGranted() {
  statusText.textContent = "Access granted. Returning to Practice…";
  allowButton.disabled = true;
  settingsButton.hidden = true;
  await chrome.runtime
    .sendMessage({ action: "microphonePermissionGranted" })
    .catch(() => {});
  setTimeout(closePermissionWindow, 650);
}

async function requestMicrophone() {
  allowButton.disabled = true;
  statusText.textContent = "Waiting for Chrome's microphone prompt…";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    await reportGranted();
  } catch (error) {
    allowButton.disabled = false;
    settingsButton.hidden = false;
    statusText.textContent =
      error.name === "NotFoundError"
        ? "No microphone was found. Connect or enable one, then try again."
        : "Chrome blocked microphone access. Open microphone settings, remove the block, then return and try again.";
  }
}

allowButton.addEventListener("click", requestMicrophone);
settingsButton.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://settings/content/microphone" });
});

currentPermissionState().then((state) => {
  if (state === "granted") void reportGranted();
  if (state === "denied") {
    settingsButton.hidden = false;
    statusText.textContent =
      "Microphone access is currently blocked. Open Chrome microphone settings to allow it.";
  }
});
