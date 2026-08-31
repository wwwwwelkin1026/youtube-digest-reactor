# Privacy

Effective: August 27, 2026

youtube-digest-reactor is a GitHub-only Chrome extension with optional bring-your-own-key AI features. It has no youtube-digest-reactor account, developer-operated backend, analytics, advertising, or telemetry.

## Data the extension handles

Depending on the feature you use, youtube-digest-reactor handles:

- the canonical URL and video ID of the active YouTube video;
- transcript text and timestamps;
- video metadata such as title, channel, description, and duration;
- text you select in the transcript and nearby transcript context;
- transcript context around a timestamped note;
- content you ask to translate;
- notes you save;
- words, chunks, lines, practice attempts, review history, and locally recorded microphone audio;
- optional AI provider configuration — provider, Base URL, model, and its API key; and
- cached transcript, digest, and translation results; and
- optional speech audio handled by Chrome's speech recognition service when you explicitly enable the word-match option.

## Where data goes

### YouTube

youtube-digest-reactor reads caption-track metadata already exposed by the active YouTube player's page data, selects a native track, and requests that track directly from `https://www.youtube.com/api/timedtext`. No transcript-provider account or API key is used. The extension does not upload video audio or request an AI-generated transcript.

### Your configured AI provider

AI feature content is sent to the provider you choose in Settings — Volcano Ark (Doubao) by default, or DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, SiliconFlow, OpenAI, or any custom OpenAI-compatible endpoint you enter. What is sent:

- transcript plus relevant title, channel, description, or duration for an overview;
- selected text plus nearby transcript context for an explanation;
- small semantic transcript batches currently needed for progressive Chinese
  translation, or requested overview or explanation content;
- nearby transcript context and video metadata when polishing a saved note.
- a bounded set of exact transcript segments when identifying useful words, natural chunks, and memorable lines for Practice.

You choose the provider, Base URL, and model in Settings, and you supply the matching API key. The key is sent only to the Base URL you configured. Changing the provider changes which company receives your transcript content, so review that provider's terms before you switch.

The Base URL must use `https` (plain `http` is accepted only for `localhost`, for a local model server). Reaching any endpoint other than Volcano Ark requires an explicit Chrome permission prompt that you must accept; you can revoke it later from the extension's card at `chrome://extensions`.

Requests go directly from the extension to YouTube or, when you use an AI feature, to your configured provider. Those requests are authenticated with the optional key you supply. youtube-digest-reactor's developer does not proxy or receive these requests.

Those services process data under their own terms, privacy policies, retention practices, and account settings. Do not send confidential, personal, or regulated content unless their terms and your obligations permit it.

## Local storage and retention

youtube-digest-reactor uses Chrome's local extension storage, not a youtube-digest-reactor cloud service.

- AI provider settings and the optional API key remain on the device in Chrome's extension storage.
- Saved notes remain until you delete them or remove/clear the extension's data. The extension keeps up to 100 notes.
- Practice history, review items, and learning points are stored in Chrome local extension storage. Recorded audio files are stored locally in extension IndexedDB. They are not sent to youtube-digest-reactor or to your AI provider.
- The optional word-match checkbox uses Chrome's Web Speech Recognition feature. It is off by default. When enabled, Chrome may send live speech audio to its online recognition service under the browser provider's terms. youtube-digest-reactor stores only the resulting recognized text and local feedback with the attempt.
- Recent transcript, digest, and per-segment translation cache entries are stored
  locally. The cache is limited to 20 videos, and entries older than 30 days are
  removed when the side panel opens.

Chrome extension storage is not a password vault. Anyone with sufficient access to your browser profile or device may be able to recover locally stored keys or content. Use scoped keys where providers support them, set spending limits, and rotate or revoke a key if the device or browser profile is compromised.

To remove data:

- delete individual saved notes in youtube-digest-reactor;
- use the Options page to clear cached digests, delete all notes, or reset settings, practice history, review items, and recorded audio;
- remove the extension or clear its stored data from Chrome to delete all local settings, keys, notes, and cache entries; and
- revoke the key in your AI provider's console to stop its future use.

Clearing local data does not delete information already processed or retained by YouTube or your AI provider. Use each service's controls for service-side requests.

## Permissions

youtube-digest-reactor uses Chrome permissions for these purposes:

- `sidePanel`: display the youtube-digest-reactor interface beside YouTube.
- `storage`: store settings, keys, notes, and cached results locally.
- `tabs`: identify and interact with the active YouTube tab.
- `scripting`: coordinate the extension's YouTube page controls.
- `webRequest`: observe only YouTube native caption requests so a short-lived, session-bound protected subtitle URL can be reused when the page Performance API hides it. Observed URLs stay in memory for at most 60 seconds and are not stored.
- YouTube host access: read the active video's URL and metadata, discover its native caption tracks, retrieve the selected track, and provide timestamp controls.
- Volcano Ark host access: provide AI overviews, explanations, translation, and note polishing with the default provider.
- Optional host access, granted only when you save a different provider: reach the Base URL you configured.

youtube-digest-reactor does not use these permissions to monitor general browsing activity.

## No sale or advertising use

youtube-digest-reactor does not sell personal information, build advertising profiles, or share data with data brokers. It does not include analytics SDKs.

## Changes

Privacy-relevant changes will be documented in this file and in the repository history. Review updates before installing a new version.

## Questions

This repository does not provide a public support or issue channel. Review this policy, the source code, and each provider's documentation before using the extension. For a vulnerability or accidental secret exposure, follow the private process in [SECURITY.md](SECURITY.md).
