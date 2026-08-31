# youtube-digest-reactor

[English](README.md) | [简体中文](README.zh-CN.md)

Turn every YouTube video into a resource for deep learning. youtube-digest-reactor brings transcripts, bilingual translation, shadowing practice, AI study guidance, and timestamped notes into one Chrome side panel, so you can study ideas and language without losing your place.

- Turn captions into a readable, searchable learning resource.
- Learn languages with the original transcript, a Simplified Chinese translation, or an aligned bilingual view.
- Build understanding with an AI overview, chapters, key quotes, and selected-text explanations.
- Navigate long videos by clicking timestamps in the transcript, overview, or notes.
- Save polished timestamped notes for later study.
- Repeat a sentence, move directly to the previous or next subtitle, change playback speed, record locally, compare takes, and build a review list.
- Show English, Chinese, or bilingual immersive subtitles directly over the player.
- Collect saved words, chunks, and lines into a word book that spans every video, and export it as CSV or an Anki deck.
- Use the interface in English or Chinese, switchable from the side panel header or the settings page.
- Read native subtitles directly from the current YouTube page, keep AI optional, and store recent learning data locally in Chrome.

youtube-digest-reactor is a local GitHub project. Native transcript features do not require a transcript-provider account or API key. Optional AI features use your own API key with the AI provider you choose. The project is not available through the Chrome Web Store and does not run a developer-operated server.

## Credits

youtube-digest-reactor is a personal remix of [zarazhangrui/youtube-digest](https://github.com/zarazhangrui/youtube-digest) by Zara Zhang, released under the MIT License. The original copyright notice is preserved in [LICENSE](LICENSE). This fork adds its own changes and is not affiliated with, endorsed by, or supported by the upstream author. Please do not send bug reports about this fork upstream.

## New in v1.8.0

Transcript retrieval was the main repair. The player's caption request is now captured through a `PerformanceObserver` instead of `performance.getEntriesByType("resource")`, whose 250-entry buffer a playing video fills with media segments within seconds — the main reason transcripts worked on a fresh page and failed after watching for a while. The caption selection is also cleared before being re-selected so the player issues a real network request, languages are matched by base code so `en`, `en-US`, and `en-GB` are no longer separate tracks, the whole `/next` response is searched for every `getTranscriptEndpoint` and retried once on failure, both automatic and creator-provided caption kinds are tried when calling the transcript endpoint directly, and a video that genuinely exposes no caption track is reported as such rather than as a changed video. On the learning side, every learning point now has an `x` that hides it for good across videos, transcript highlights, the review list, and the exported document, and clicking a point toggles it in and out of the review list. Saving a point also records the sentence it appeared in, the video title, and the timestamp in a new cross-video word book, which the settings page can search, filter by type, prune, and export as CSV (with a UTF-8 BOM so Excel reads Chinese correctly) or as an Anki deck whose cards carry the term, its meaning, the source sentence, and a timestamped video link; `Export .md` no longer appends the full transcript. Shadowing recordings no longer accumulate forever: audio is deleted alongside trimmed practice attempts, capped at 200 recordings and 100 MB with the oldest evicted first, and swept when its practice history has aged out, while the settings page reports how much space recordings use and can delete them without touching practice history or scores. Transcript translation now sends 12 segments per request with two requests in flight, cutting the initial preload from six sequential requests to two concurrent ones. Finally, the side panel has an English/Chinese switch that shares one preference with the settings page, falls back to the browser's own language when nothing has been chosen, and reads back shadowing feedback in the newly selected language, because feedback is stored as message keys rather than finished prose.

## Earlier in the 1.7 series

The 1.7 releases renamed the extension to `youtube-digest-reactor` and gave the side panel, settings, microphone permission page, player controls, highlights, and icon a low-saturation powder-pink and white visual system. The in-player subtitle layer became a translucent window you can move with a dedicated handle and resize from any edge or corner, with its size, position, and typography remembered per video, and with its controls collapsed to plain text during playback until you hover or pause. Practice moved into the subtitle toolbar next to a playback-speed control synchronized with the Practice tab, and Chinese subtitle translations were preloaded in contextual batches so bilingual playback stays ahead of the current line. Transcript retrieval also grew more resilient across the series: requests that time out fall through to the next retrieval method instead of sitting on "Fetching transcript" forever, PoToken-protected captions can be recovered through a second read-only Chrome request observer, YouTube's built-in `get_transcript` endpoint serves as a direct fallback when `/next` stops exposing transcript-panel metadata, caption segments are parsed recursively across current and future response wrappers, and a video with no captions at all is reported as such instead of as a protected-request failure.

## Previous learning improvements

- Add structured word and chunk explanations with English meaning first, usage notes, related forms, and additional examples.
- Keep Chinese help hidden by default behind a learner-controlled Chinese explanation button.
- Turn identified and saved words or chunks into calm interactive transcript highlights. Hover to reveal the color block, then click for Explain, Practice line, or Add to review actions.

- Replace manual A-B timestamp fields with Previous line and Next line controls that automatically use each subtitle's aligned time range.
- Rename the player-subtitle control and explain that it overlays the selected Original, Chinese, or bilingual learning subtitles on the video.

- Work around Chrome's suppressed side-panel microphone prompt with a dedicated one-time permission window and clear blocked-permission recovery.

- Add a Practice tab with sentence repetition, previous and next line navigation, five playback speeds, local microphone recording, original and recorded playback, repeated takes, review saving, and practice statistics.
- Add an immersive player subtitle layer with English, Chinese, and bilingual modes. Start Practice directly from the current player subtitle.
- Save selected words and chunks manually, or use Doubao to identify useful words, natural chunks, and memorable lines from exact source subtitles.
- Generate local word-match, pace, silence, and microphone-clipping guidance. Optional Chrome speech recognition is off until selected and may use Chrome's online speech service.
- Build personalized local review guidance and export vocabulary, chunks, key lines, practice issues, and the full transcript as a Markdown study document.

## Previous transcript improvements

- Read structured caption segments from YouTube's built-in searchable transcript API before attempting protected timedtext downloads.
- Keep the source transcript in its native language when reusing a PoToken-protected player request, even if YouTube is currently displaying translated captions. Older digest caches are refreshed automatically; saved notes are preserved.
- Recover PoToken-protected native captions by reusing the active YouTube player's successful, session-bound subtitle request.
- Fetch native captions inside the active YouTube page so signed-in cookies and visitor state are preserved, and replace raw JSON errors with actionable messages.
- Use Doubao Seed 2.0 Lite through Volcano Ark for every optional AI feature; DeepSeek is no longer used.
- Read native captions directly from the active YouTube page without Supadata or another transcript-provider key.
- Use transcript reading, search, copying, export, timestamp navigation, and exact selected-text notes without an AI key.
- Search transcript words or phrases and move through every match.
- Use one Original, Chinese, or bilingual setting across Transcript, Overview, and Notes. New videos stay in Original by default.
- Translate visible Overview and Notes content progressively in small cached batches.
- Explain selected transcript text or save it directly as a timestamped note.
- Keep your transcript position across navigation, with the panel closing automatically outside YouTube video pages.

## Install with your coding agent

You do not need to understand the code or use the command line. Send this message to your coding agent:

> Download or clone this project into a permanent folder I choose, tell me its exact full path, and use that same folder for Chrome's Load unpacked step. If I need a suggestion during this first installation, offer `~/Documents/youtube-digest-reactor` on macOS or Linux, or `%USERPROFILE%\Documents\youtube-digest-reactor` on Windows, but do not assume either path. Walk me through installation and setup in simple terms. https://github.com/wwwwwelkin1026/youtube-digest-reactor

Your agent should:

1. Ask where you want to keep the project, download or clone it there, and tell you the exact full path. If you want a suggestion, it can offer `~/Documents/youtube-digest-reactor` on macOS or Linux, or `%USERPROFILE%\Documents\youtube-digest-reactor` on Windows.
2. Explain that native transcript features require no API key, and open the official Volcano Ark page only if you want AI features.
3. Walk you through selecting the exact project folder you chose in Chrome with **Load unpacked**.
4. Show you where to choose an AI provider and enter its optional API key in the extension's **Settings** page.
5. Open a YouTube video with captions and confirm the transcript and translation work.

Keep this folder in the same place after installation. If you move or delete it, Chrome's unpacked extension stops working until you load the extension again from its new permanent folder.

Never paste an API key into an AI chat, source file, screenshot, or public message. Enter the optional AI provider key yourself, directly in youtube-digest-reactor Settings. Your coding agent can point to the correct field without seeing the key.

## Install manually

If you prefer to do it yourself:

1. Open [github.com/wwwwwelkin1026/youtube-digest-reactor](https://github.com/wwwwwelkin1026/youtube-digest-reactor).
2. Choose **Code**, then **Download ZIP**.
3. Choose a permanent folder and unzip the project there. Optional suggestions are `~/Documents/youtube-digest-reactor` on macOS or Linux, or `%USERPROFILE%\Documents\youtube-digest-reactor` on Windows. You may use a different folder.
4. In Chrome, open `chrome://extensions`.
5. Turn on **Developer mode**.
6. Click **Load unpacked**.
7. Select the exact project folder you chose, which must contain `manifest.json`.
8. Pin youtube-digest-reactor from Chrome's Extensions menu if you want quick access.

Because this is an unpacked extension, it does not update automatically. After downloading an update or changing local files, click **Reload** on the youtube-digest-reactor card at `chrome://extensions`, then refresh open YouTube tabs. Moving or deleting the source folder breaks the unpacked extension until you load it again from the new location.

## Optional AI setup

No API key is required to read, search, copy, or export native subtitles, jump by timestamp, or save exact selected transcript text. youtube-digest-reactor reads the caption-track metadata already exposed by the active YouTube player and requests that native track directly from YouTube.

Choose a provider and add an **API key** only when you want overviews, explanations, Simplified Chinese translation, automatic learning-point identification, or automatic note polishing.

### Choose an AI provider and get an API key

Open **Settings** from the side panel. You can also open the youtube-digest-reactor **Options** page from its card at `chrome://extensions` or by right-clicking its toolbar icon.

1. Pick a provider from the **Provider** menu. Its **Base URL** and **Model** are filled in for you, and both stay editable.
2. Create an API key on that provider's console — the **Get an API key** link next to the field goes straight there.
3. Copy the key immediately. Providers often show the full key only once.
4. Paste it into **API key** and choose **Save settings**.
5. Chrome asks for permission the first time you save a provider other than Volcano Ark. Choose **Allow**, or the extension cannot reach that endpoint.
6. Choose **Test connection** to confirm the key, endpoint, and model work together.

Paste the key only into that Settings field. Never paste a key into an AI chat, repository file, screenshot, or public message.

#### Supported providers

| Provider | Base URL | Default model |
| --- | --- | --- |
| Volcano Ark (Doubao) | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seed-2-0-lite-260215` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Qwen (Alibaba Bailian) | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| Zhipu GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-plus` |
| Moonshot Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| SiliconFlow | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V3` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Custom | you supply it | you supply it |

Every provider is reached over the OpenAI-compatible `POST {Base URL}/chat/completions` protocol, so **Custom** works with any gateway that speaks it, including a local server on `localhost`. The model field is free text: to use a newer model from the same provider, type its id — no code change needed.

Requests to Volcano Ark run in non-thinking mode for responsive, predictable interactions; that provider-specific option is not sent to anyone else. The Base URL must use `https`, except on `localhost`.

The optional key and settings are stored in Chrome's local extension storage on your device.

## Use youtube-digest-reactor

1. Open a standard YouTube watch page with captions.
2. Click the youtube-digest-reactor extension icon to open the side panel.
3. Read the timestamped transcript, or choose **Original**, **中文**, or **双语**.
4. Open **Overview** when you want AI-generated chapters and key quotes.
5. Select transcript text when you want an AI explanation.
6. Save a note from the player or a key quote, then revisit it from **Notes**.
7. Open **Practice**, choose a subtitle line, loop and record it, then add difficult material to review or export a Markdown study document.

## What works today

- Google Chrome 116 or newer, using the Side Panel API.
- Standard `youtube.com/watch` video pages.
- Native subtitle tracks exposed by the active YouTube player. youtube-digest-reactor prefers creator-provided English, then automatic English, then another available native language.
- Original, Simplified Chinese, and aligned bilingual transcript views.
- AI overviews, selected-text explanations, translation, and automatic note polishing.
- Sentence repetition, previous and next subtitle navigation, speed control, local recordings, practice history, manual vocabulary and chunk saving, review recommendations, and Markdown export.
- Optional AI learning-point identification and optional Chrome speech recognition for a word-match score.
- Local notes and a local cache for recent transcript and digest results.
- A cross-video word book with CSV and Anki export.
- English and Chinese interface copy.
- Doubao Seed 2.0 Lite for all published AI features. Other providers require a local code adaptation and are not supported by this published version.

Shorts, live streams, private or access-restricted videos, and videos without an available native transcript may not work. Firefox, Safari, mobile browsers, and other Chromium browsers are not currently tested or supported.

youtube-digest-reactor does not request AI-generated transcripts or perform local audio transcription when native captions are unavailable. Direct caption extraction relies on YouTube's watch-page player data, which is not a stable public transcript API and may require maintenance after YouTube changes its page implementation.

## Remix it with your coding agent

This is a personal remix project. Upstream issues and pull requests are not accepted. If something breaks or you want a new feature, download or fork your own copy and ask your coding agent to fix, remix, or personalize it for you.

youtube-digest-reactor uses plain HTML, CSS, and JavaScript with no build step, so it is a friendly starting point for agent-assisted projects. Ideas to try:

- Add more translation languages and let each person choose a learning language.
- Create customized summary templates for lectures, interviews, tutorials, reviews, or research talks.
- Build a vocabulary notebook that saves a word, its sentence, meaning, and video timestamp.
- Export notes and vocabulary to Markdown, CSV, Anki, or another study tool.
- Add personal topic filters that highlight the chapters most relevant to a goal.
- Add optional local-model support for a different privacy and cost tradeoff.
- Improve accessibility with keyboard navigation, font controls, and higher-contrast themes.

Ask your agent to preserve the bring-your-own-key model, keep secrets out of source files, run the checks below, and test the remix on real videos.

Switching AI provider or model no longer needs a code change: choose one in Settings, or pick **Custom** and enter any OpenAI-compatible Base URL. See [Choose an AI provider and get an API key](#choose-an-ai-provider-and-get-an-api-key).

## Privacy and data flow

youtube-digest-reactor reads subtitles and makes optional provider requests directly from the extension:

1. It reads native caption-track metadata from the active YouTube player and requests the selected track directly from YouTube.
2. It sends the transcript and relevant video metadata to Doubao only when you request AI features.
3. Focused features send only the content they need, such as selected text with context or small transcript batches for translation.
4. It stores the optional AI key, settings, notes, word book, practice history, and recent cache entries locally in Chrome. Shadowing recordings are held in the browser's IndexedDB under a 200-recording, 100 MB budget and can be deleted from the settings page at any time.

There is no youtube-digest-reactor account system, advertising, analytics, or telemetry. YouTube and, when used, Doubao process data under their own terms and privacy policies. See [PRIVACY.md](PRIVACY.md) for details.

## Troubleshooting

### The Digest button is missing on a YouTube video

- At `chrome://extensions`, find youtube-digest-reactor and click **Reload**, then refresh the YouTube tab.
- Confirm that you are on a standard `https://www.youtube.com/watch?...` page, not a Short, embed, or live page.
- The current version automatically follows YouTube when its responsive action bar changes. Wait a moment after the page finishes loading.
- If you have an older downloaded copy, resizing the YouTube window horizontally once may reveal the button. Then download the latest version so resizing is no longer required.
- If it is still missing, ask your coding agent to inspect the content script on that exact video page.

### The side panel does not open

- Confirm that you are on a standard `https://www.youtube.com/watch?...` page.
- At `chrome://extensions`, confirm youtube-digest-reactor is enabled and click **Reload**.
- Refresh the YouTube tab after reloading the extension.
- Ask your coding agent to inspect the extension if the problem continues.

### AI features ask for setup

- Transcript reading does not require setup. Open **Settings** and save a provider and key only for AI features.
- Volcano Ark (Doubao) is preselected, so an existing setup keeps working. Change **Provider**, **Base URL**, or **Model** at any time.
- If Settings says a previous provider was removed, pick a provider and enter its key. The old AI key was cleared so it could not be reused with the wrong service.

### No transcript is found

- Confirm the video is public and has native captions.
- Refresh the YouTube tab after reloading the extension so the content script and page player state are current.
- Turn captions on once in the YouTube player if YouTube has not exposed the track yet, then retry.
- v1.8.0 fixed caption requests being dropped by the browser's performance buffer after extended playback. Update first if you are on an earlier version.

youtube-digest-reactor will not fall back to generated transcription.

### AI requests fail

- Use **Test connection** in Settings first: it reports the provider's own error message.
- A `401` or `403` usually means the key or account access is invalid for the configured provider.
- A `429` usually means a provider rate or spending limit was reached.
- Confirm the key was created in the console for the provider you selected, and that the account has available credit.
- Check that **Base URL** and **Model** match that provider, and that Chrome was allowed to access the endpoint.

Never share API keys, private transcripts, or personal notes in chats, screenshots, or logs.

## Checks for coding agents

This project is plain HTML, CSS, and JavaScript. There is no build step, no dependency to install, and no `package.json`. After changing the project, ask your coding agent to run these checks from the project folder.

Syntax-check every script:

```bash
for f in *.js; do node --check "$f" || echo "SYNTAX ERROR: $f"; done
```

Validate the extension manifest:

```bash
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest.json is valid')"
```

Scan for credentials accidentally left in source before you commit:

```bash
grep -rnE "(sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._-]{20,})" --include="*.js" --include="*.json" --include="*.html" . && echo "POSSIBLE SECRET FOUND" || echo "no hardcoded credentials found"
```

There is no automated test suite. If you want one, ask your coding agent to add a test harness and a `package.json` first.

The agent must also click **Reload** on the extension at `chrome://extensions` and test several real YouTube videos. These checks catch syntax, manifest, and secret mistakes only. They do not prove that live provider requests and YouTube interactions work.

## License

MIT. See [LICENSE](LICENSE).
