const YTD_OPTIONS = (() => {
  const LANGUAGE_STORAGE_KEY = "ytd_options_language";
  const PREVIEW_STORAGE_PREFIX = "youtubeDigestPreview:";
  const SUPPORTED_LANGUAGES = new Set(["en", "zh-CN"]);

  const COPY = {
    en: {
      pageTitle: "youtube-digest-reactor Settings",
      languageGroupLabel: "Interface language",
      heading: "Configure optional AI features",
      lede:
        "Native subtitles are read directly from the current YouTube page. Your API key stays in this Chrome profile and is used only when you request an AI feature.",
      aiProvider: "AI provider",
      providerLabel: "Provider",
      providerHelp:
        "Pick a preset to fill in its endpoint and model, or choose Custom for any OpenAI-compatible service. Both fields stay editable.",
      baseUrlLabel: "Base URL",
      baseUrlHelp:
        "The API root, without /chat/completions. Must use https, except for localhost.",
      modelLabel: "Model",
      modelHelp:
        "Edit this freely to use a newer model from the same provider.",
      apiKeyLabel: "API key",
      apiKeyHelp:
        "The key is stored only in this Chrome profile and is sent only to the endpoint above. ",
      providerKeyLink: "Get an API key",
      helpSuffix: ".",
      privacyNote:
        "When you use AI features, the provider you configure above receives the video transcript and relevant video context. Transcript reading, search, copying, exporting, and exact selected-text notes work without a key.",
      testConnection: "Test connection",
      saveSettings: "Save settings",
      wordBook: "Word book",
      wordBookHelp:
        "Words, chunks, and lines you save in the Practice tab are collected here across every video, together with the sentence they came from.",
      wordBookFilter: "Filter by text, meaning, or video",
      wordBookFilterLabel: "Filter the word book",
      wordBookKindLabel: "Filter by type",
      wordBookKindAll: "All types",
      wordBookKindWord: "Words",
      wordBookKindChunk: "Chunks",
      wordBookKindQuote: "Key lines",
      wordBookKindLine: "Practice lines",
      wordBookCount: ({ shown, total }) =>
        total
          ? shown === total
            ? `${total} saved item${total === 1 ? "" : "s"}.`
            : `Showing ${shown} of ${total} saved items.`
          : "Nothing saved yet. Open the Practice tab on a video and tap a learning point to save it.",
      wordBookEmpty: "No items match this filter.",
      wordBookRemove: "Remove",
      wordBookSeen: ({ count }) => `seen ${count}×`,
      exportCsv: "Export CSV",
      exportAnki: "Export for Anki",
      clearWordBook: "Clear word book",
      clearWordBookConfirm:
        "Delete every saved word, chunk, and line from the word book? Exported files are not affected.",
      wordBookCleared: "The word book is empty.",
      wordBookRemoved: "Removed from the word book.",
      wordBookExported: ({ count }) =>
        `Exported ${count} item${count === 1 ? "" : "s"}.`,
      wordBookExportEmpty: "There is nothing to export yet.",
      localData: "Local data",
      localDataHelp:
        "Digests, translations, notes, practice history, and recordings are stored only in this Chrome profile. You can remove them at any time.",
      clearCache: "Clear cached digests",
      clearRecordings: "Delete shadowing recordings",
      deleteNotes: "Delete all notes",
      resetData: "Reset extension data",
      footer:
        'Read <a href="PRIVACY.md" target="_blank">PRIVACY.md</a> in the repository for the complete data-flow description.',
      migrationWarning:
        "Settings from a retired AI provider were removed safely and the old key was cleared. Choose a provider and enter a key only if you want AI features.",
      saving: "Saving…",
      saved:
        "Saved. Native transcript features work without an AI key; reopen youtube-digest-reactor to use AI settings.",
      saveFailed: "Could not save settings. Please try again.",
      badBaseUrl:
        "Enter a valid https Base URL, for example https://api.example.com/v1.",
      permissionNeeded: ({ origin }) =>
        `Chrome access to ${origin} is required. Save again and choose Allow.`,
      permissionDenied:
        "Settings were not saved because access to that endpoint was declined.",
      testing: "Testing…",
      testPassed: "Connection works.",
      testFailed: ({ message }) => `Failed: ${message}`,
      testUnavailable:
        "Testing requires the installed extension. Reload it from chrome://extensions.",
      testNeedsKey: "Enter an API key before testing.",
      clearedDigests: ({ count }) =>
        `Cleared ${count} cached digest${count === 1 ? "" : "s"}.`,
      recordingUsage: ({ count, megabytes }) =>
        count
          ? `${count} shadowing recording${count === 1 ? "" : "s"} stored, about ${megabytes} MB. The newest 200 recordings and 100 MB are kept automatically.`
          : "No shadowing recordings stored.",
      recordingsCleared:
        "Deleted all shadowing recordings. Practice history and scores were kept.",
      recordingsClearFailed:
        "Could not delete the recordings. Close the youtube-digest-reactor side panel and try again.",
      notesDeleted: "Deleted all saved notes.",
      resetConfirm:
        "Delete API keys, cached digests, translations, notes, practice history, and recordings from this Chrome profile?",
      allDataDeleted: "All youtube-digest-reactor data was deleted.",
      settingsLoadFailed:
        "Could not load saved settings. You can still preview this page.",
    },
    "zh-CN": {
      pageTitle: "youtube-digest-reactor 设置",
      languageGroupLabel: "界面语言",
      heading: "配置可选的 AI 功能",
      lede:
        "原生字幕直接从当前 YouTube 页面读取。API Key 仅保存在当前 Chrome 个人资料中，并且只在你主动使用 AI 功能时使用。",
      aiProvider: "AI 服务",
      providerLabel: "服务商",
      providerHelp:
        "选择预设会自动填入对应的接口地址和模型；也可以选「自定义」接入任意 OpenAI 兼容服务。两个字段都可以手动修改。",
      baseUrlLabel: "接口地址 (Base URL)",
      baseUrlHelp:
        "填 API 根地址，不要带 /chat/completions。必须使用 https（localhost 除外）。",
      modelLabel: "模型",
      modelHelp: "可自由修改，用同一服务商的新模型时无需改代码。",
      apiKeyLabel: "API Key",
      apiKeyHelp:
        "密钥仅保存在当前 Chrome 个人资料中，且只会发送到上面填写的接口地址。",
      providerKeyLink: "获取 API Key",
      helpSuffix: "。",
      privacyNote:
        "使用 AI 功能时，你在上面配置的服务商会收到视频字幕及相关视频上下文。不填写密钥也可以阅读、搜索、复制、导出字幕，并保存准确选中的原文。",
      testConnection: "测试连接",
      saveSettings: "保存设置",
      wordBook: "生词本",
      wordBookHelp:
        "你在 Practice 标签中保存的单词、词组和句子会跨视频汇总到这里，并附带它们出现的原句。",
      wordBookFilter: "按文本、释义或视频筛选",
      wordBookFilterLabel: "筛选生词本",
      wordBookKindLabel: "按类型筛选",
      wordBookKindAll: "全部类型",
      wordBookKindWord: "单词",
      wordBookKindChunk: "词组搭配",
      wordBookKindQuote: "金句",
      wordBookKindLine: "跟读句子",
      wordBookCount: ({ shown, total }) =>
        total
          ? shown === total
            ? `共 ${total} 条。`
            : `显示 ${total} 条中的 ${shown} 条。`
          : "还没有保存任何内容。在视频的 Practice 标签中点击学习点即可保存。",
      wordBookEmpty: "没有符合筛选条件的内容。",
      wordBookRemove: "移除",
      wordBookSeen: ({ count }) => `出现 ${count} 次`,
      exportCsv: "导出 CSV",
      exportAnki: "导出到 Anki",
      clearWordBook: "清空生词本",
      clearWordBookConfirm:
        "确定要删除生词本中全部已保存的单词、词组和句子吗？已导出的文件不受影响。",
      wordBookCleared: "生词本已清空。",
      wordBookRemoved: "已从生词本中移除。",
      wordBookExported: ({ count }) => `已导出 ${count} 条。`,
      wordBookExportEmpty: "当前没有可导出的内容。",
      localData: "本地数据",
      localDataHelp:
        "摘要、翻译、笔记、练习记录和录音仅保存在当前 Chrome 个人资料中。你可以随时删除。",
      clearCache: "清除缓存的摘要",
      clearRecordings: "删除跟读录音",
      deleteNotes: "删除全部笔记",
      resetData: "重置扩展数据",
      footer:
        '完整数据流说明请参阅仓库中的 <a href="PRIVACY.md" target="_blank">PRIVACY.md</a>。',
      migrationWarning:
        "已安全移除已停用 AI 服务的设置和旧密钥。只有需要 AI 功能时，才需要重新选择服务商并填写 API Key。",
      saving: "正在保存…",
      saved:
        "已保存。原生字幕功能不需要 AI 密钥；重新打开 youtube-digest-reactor 后即可使用新的 AI 设置。",
      saveFailed: "无法保存设置，请重试。",
      badBaseUrl: "请填写有效的 https 接口地址，例如 https://api.example.com/v1。",
      permissionNeeded: ({ origin }) =>
        `需要 Chrome 授权访问 ${origin}。请再次点击保存并选择「允许」。`,
      permissionDenied: "未获得该接口地址的访问授权，设置未保存。",
      testing: "正在测试…",
      testPassed: "连接正常。",
      testFailed: ({ message }) => `失败：${message}`,
      testUnavailable:
        "测试功能需要在已安装的扩展中使用。请从 chrome://extensions 重新加载。",
      testNeedsKey: "请先填写 API Key 再测试。",
      clearedDigests: ({ count }) => `已清除 ${count} 条缓存摘要。`,
      recordingUsage: ({ count, megabytes }) =>
        count
          ? `已保存 ${count} 段跟读录音，约 ${megabytes} MB。系统会自动只保留最近 200 段、总计 100 MB 以内。`
          : "当前没有保存任何跟读录音。",
      recordingsCleared: "已删除全部跟读录音，练习记录和评分仍然保留。",
      recordingsClearFailed:
        "无法删除录音。请先关闭 youtube-digest-reactor 侧边栏后重试。",
      notesDeleted: "已删除全部已保存的笔记。",
      resetConfirm:
        "要从当前 Chrome 个人资料中删除 API 密钥、缓存摘要、翻译、笔记、练习记录和录音吗？",
      allDataDeleted: "已删除全部 youtube-digest-reactor 数据。",
      settingsLoadFailed: "无法加载已保存的设置，但你仍可预览此页面。",
    },
  };

  function normalizeLanguage(language) {
    return SUPPORTED_LANGUAGES.has(language) ? language : "en";
  }

  function translate(language, key, params = {}) {
    const normalizedLanguage = normalizeLanguage(language);
    const value = COPY[normalizedLanguage][key] ?? COPY.en[key] ?? "";
    return typeof value === "function" ? value(params) : value;
  }

  function createStorageAdapter(chromeApi, fallbackStorage) {
    const chromeStorage = chromeApi?.storage?.local;
    const memoryStorage = new Map();

    function fallbackKeys() {
      const keys = [];
      if (!fallbackStorage) return keys;
      try {
        for (let index = 0; index < fallbackStorage.length; index += 1) {
          const key = fallbackStorage.key(index);
          if (key?.startsWith(PREVIEW_STORAGE_PREFIX)) keys.push(key);
        }
      } catch (_error) {
        return [];
      }
      return keys;
    }

    function readFallbackValue(key) {
      try {
        const rawValue = fallbackStorage?.getItem(
          `${PREVIEW_STORAGE_PREFIX}${key}`,
        );
        if (rawValue !== null && rawValue !== undefined) {
          return JSON.parse(rawValue);
        }
      } catch (_error) {
        // Fall through to memory when localStorage is unavailable or malformed.
      }
      return memoryStorage.get(key);
    }

    function writeFallbackValue(key, value) {
      memoryStorage.set(key, value);
      try {
        fallbackStorage?.setItem(
          `${PREVIEW_STORAGE_PREFIX}${key}`,
          JSON.stringify(value),
        );
      } catch (_error) {
        // The in-memory copy keeps a restricted preview functional.
      }
    }

    return {
      async get(keys) {
        if (chromeStorage) return chromeStorage.get(keys);

        const requestedKeys =
          keys === null
            ? [
                ...new Set([
                  ...memoryStorage.keys(),
                  ...fallbackKeys().map((key) =>
                    key.slice(PREVIEW_STORAGE_PREFIX.length),
                  ),
                ]),
              ]
            : Array.isArray(keys)
              ? keys
              : [keys];

        return Object.fromEntries(
          requestedKeys
            .map((key) => [key, readFallbackValue(key)])
            .filter(([, value]) => value !== undefined),
        );
      },

      async set(items) {
        if (chromeStorage) return chromeStorage.set(items);
        for (const [key, value] of Object.entries(items)) {
          writeFallbackValue(key, value);
        }
      },

      async remove(keys) {
        if (chromeStorage) return chromeStorage.remove(keys);
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          memoryStorage.delete(key);
          try {
            fallbackStorage?.removeItem(`${PREVIEW_STORAGE_PREFIX}${key}`);
          } catch (_error) {
            // Memory removal is sufficient for this preview session.
          }
        }
      },

      async clear() {
        if (chromeStorage) return chromeStorage.clear();
        memoryStorage.clear();
        for (const key of fallbackKeys()) {
          try {
            fallbackStorage.removeItem(key);
          } catch (_error) {
            // Continue clearing any remaining preview keys.
          }
        }
      },
    };
  }

  // With no saved choice, follow the browser rather than forcing English on a
  // Chinese-speaking learner. The side panel reads the same key the same way.
  function detectLanguage(navigatorLike) {
    const candidates = [
      navigatorLike?.language,
      ...(Array.isArray(navigatorLike?.languages) ? navigatorLike.languages : []),
    ];
    for (const candidate of candidates) {
      if (String(candidate || "").toLowerCase().startsWith("zh")) return "zh-CN";
    }
    return "en";
  }

  async function readPreferredLanguage(storage, navigatorLike) {
    const stored = await storage.get(LANGUAGE_STORAGE_KEY);
    const saved = stored[LANGUAGE_STORAGE_KEY];
    if (SUPPORTED_LANGUAGES.has(saved)) return saved;
    return detectLanguage(navigatorLike);
  }

  async function persistPreferredLanguage(storage, language) {
    const normalizedLanguage = normalizeLanguage(language);
    await storage.set({ [LANGUAGE_STORAGE_KEY]: normalizedLanguage });
    return normalizedLanguage;
  }

  function updateLanguageButtonState(buttons, language) {
    const normalizedLanguage = normalizeLanguage(language);
    for (const button of buttons) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.language === normalizedLanguage),
      );
    }
  }

  function getSafeLocalStorage(root) {
    try {
      return root.localStorage;
    } catch (_error) {
      return null;
    }
  }

  function initialize(root = globalThis) {
    const doc = root.document;
    const settingsApi = root.YTD_SETTINGS;
    if (!doc || !settingsApi) return;

    const storage = createStorageAdapter(
      root.chrome,
      getSafeLocalStorage(root),
    );
    const form = doc.getElementById("settingsForm");
    const aiProviderSelect = doc.getElementById("aiProvider");
    const aiBaseUrlInput = doc.getElementById("aiBaseUrl");
    const aiModelInput = doc.getElementById("aiModel");
    const aiApiKeyInput = doc.getElementById("aiApiKey");
    const providerKeyLink = doc.getElementById("providerKeyLink");
    const testConnectionBtn = doc.getElementById("testConnectionBtn");
    const testStatus = doc.getElementById("testStatus");
    const saveStatus = doc.getElementById("saveStatus");
    const dataStatus = doc.getElementById("dataStatus");
    const recordingUsage = doc.getElementById("recordingUsage");
    const wordBookList = doc.getElementById("wordBookList");
    const wordBookCount = doc.getElementById("wordBookCount");
    const wordBookStatus = doc.getElementById("wordBookStatus");
    const wordBookSearch = doc.getElementById("wordBookSearch");
    const wordBookKind = doc.getElementById("wordBookKind");
    let wordBookEntries = [];
    const languageButtons = [...doc.querySelectorAll("[data-language]")];
    const statusStates = new Map();
    let currentLanguage = "en";

    function renderStatus(element) {
      const state = statusStates.get(element);
      element.textContent = state
        ? translate(currentLanguage, state.key, state.params)
        : "";
    }

    function setStatus(element, key, params = {}) {
      statusStates.set(element, { key, params });
      renderStatus(element);
    }

    function clearStatus(element) {
      statusStates.delete(element);
      renderStatus(element);
    }

    function applyLanguage(language) {
      currentLanguage = normalizeLanguage(language);
      doc.documentElement.lang = currentLanguage;
      doc.title = translate(currentLanguage, "pageTitle");

      for (const element of doc.querySelectorAll("[data-i18n]")) {
        element.textContent = translate(
          currentLanguage,
          element.dataset.i18n,
        );
      }
      for (const element of doc.querySelectorAll("[data-i18n-html]")) {
        element.innerHTML = translate(
          currentLanguage,
          element.dataset.i18nHtml,
        );
      }
      for (const element of doc.querySelectorAll("[data-i18n-aria-label]")) {
        element.setAttribute(
          "aria-label",
          translate(currentLanguage, element.dataset.i18nAriaLabel),
        );
      }

      renderProviderOptions();
      for (const element of doc.querySelectorAll("[data-i18n-placeholder]")) {
        element.setAttribute(
          "placeholder",
          translate(currentLanguage, element.dataset.i18nPlaceholder),
        );
      }

      updateLanguageButtonState(languageButtons, currentLanguage);
      for (const element of statusStates.keys()) renderStatus(element);
      // Rows carry translated type labels and buttons, so redraw them too.
      if (wordBookEntries.length) renderWordBook();
    }

    // The catalogue lives in settings.js, so the <select> is built from it
    // rather than duplicated in markup.
    function renderProviderOptions() {
      const selected = aiProviderSelect.value;
      aiProviderSelect.textContent = "";
      for (const id of settingsApi.PROVIDER_IDS) {
        const option = doc.createElement("option");
        option.value = id;
        option.textContent = settingsApi.PROVIDERS[id].label;
        aiProviderSelect.append(option);
      }
      aiProviderSelect.value = selected || settingsApi.DEFAULTS.provider;
    }

    function applyProviderPreset(providerId, { overwriteFields }) {
      const provider = settingsApi.getProvider(providerId);
      if (overwriteFields) {
        aiBaseUrlInput.value = provider.baseUrl;
        aiModelInput.value = provider.model;
      }
      if (provider.keyUrl) {
        providerKeyLink.href = provider.keyUrl;
        providerKeyLink.hidden = false;
      } else {
        // A custom endpoint has no console to link to.
        providerKeyLink.hidden = true;
      }
    }

    function readFormSettings() {
      return settingsApi.normalize({
        schemaVersion: settingsApi.SCHEMA_VERSION,
        provider: aiProviderSelect.value,
        aiApiKey: aiApiKeyInput.value,
        aiBaseUrl: aiBaseUrlInput.value,
        aiModel: aiModelInput.value,
      });
    }

    /**
     * Non-Ark endpoints are optional host permissions, so Chrome must be asked
     * before the extension can reach them.
     *
     * chrome.permissions.request() only works inside a user gesture, and an
     * await beforehand loses that gesture, so this must run before any other
     * async work in a click or submit handler.
     */
    function requestEndpointAccess(baseUrl) {
      const origin = settingsApi.originPattern(baseUrl);
      if (!origin) return Promise.resolve({ ok: false, reason: "badUrl" });
      const permissions = root.chrome?.permissions;
      // The page can be previewed outside the extension, where there is
      // nothing to grant.
      if (!permissions?.request) return Promise.resolve({ ok: true, origin });
      return permissions
        .request({ origins: [origin] })
        .then((granted) => ({
          ok: Boolean(granted),
          origin,
          reason: granted ? "" : "denied",
        }))
        .catch(() => ({ ok: false, origin, reason: "denied" }));
    }

    async function loadSettings() {
      try {
        const stored = await storage.get(settingsApi.STORAGE_KEY);
        const migration = settingsApi.migrateLegacySettings(
          stored[settingsApi.STORAGE_KEY],
        );
        const settings = migration.settings;

        aiProviderSelect.value = settings.provider;
        aiBaseUrlInput.value = settings.aiBaseUrl;
        aiModelInput.value = settings.aiModel;
        aiApiKeyInput.value = settings.aiApiKey;
        // Saved values win over the preset; only the key link follows the
        // provider here.
        applyProviderPreset(settings.provider, { overwriteFields: false });

        if (migration.migrated) {
          await storage.set({ [settingsApi.STORAGE_KEY]: settings });
        }
        // Stamping a schema version onto an older record is silent; only a
        // cleared credential is worth telling the user about.
        if (migration.credentialCleared) {
          setStatus(saveStatus, "migrationWarning");
        }
      } catch (_error) {
        setStatus(saveStatus, "settingsLoadFailed");
      }
    }

    async function loadOptions() {
      try {
        applyLanguage(await readPreferredLanguage(storage, root.navigator));
      } catch (_error) {
        applyLanguage("en");
      }
      await loadSettings();
      await renderRecordingUsage();
      await loadWordBook();
    }

    async function saveSettings(event) {
      event.preventDefault();

      if (!settingsApi.sanitizeBaseUrl(aiBaseUrlInput.value)) {
        setStatus(saveStatus, "badBaseUrl");
        return;
      }
      // Ask for host access first: awaiting anything before this would spend
      // the user gesture that chrome.permissions.request needs.
      const access = await requestEndpointAccess(aiBaseUrlInput.value);
      if (!access.ok) {
        setStatus(
          saveStatus,
          access.reason === "badUrl" ? "badBaseUrl" : "permissionDenied",
        );
        return;
      }

      setStatus(saveStatus, "saving");
      try {
        await storage.set({ [settingsApi.STORAGE_KEY]: readFormSettings() });
        setStatus(saveStatus, "saved");
      } catch (_error) {
        setStatus(saveStatus, "saveFailed");
      }
    }

    async function testConnection() {
      const runtime = root.chrome?.runtime;
      if (!runtime?.sendMessage) {
        setStatus(testStatus, "testUnavailable");
        return;
      }
      if (!settingsApi.sanitizeBaseUrl(aiBaseUrlInput.value)) {
        setStatus(testStatus, "badBaseUrl");
        return;
      }
      if (!aiApiKeyInput.value.trim()) {
        setStatus(testStatus, "testNeedsKey");
        return;
      }
      // Same gesture constraint as saving: request access before awaiting.
      const access = await requestEndpointAccess(aiBaseUrlInput.value);
      if (!access.ok) {
        setStatus(testStatus, "permissionNeeded", { origin: access.origin });
        return;
      }

      setStatus(testStatus, "testing");
      testConnectionBtn.disabled = true;
      try {
        const result = await runtime.sendMessage({
          action: "testAiConnection",
          settings: readFormSettings(),
        });
        if (result?.success) setStatus(testStatus, "testPassed");
        else
          setStatus(testStatus, "testFailed", {
            message: result?.error || "Unknown error",
          });
      } catch (error) {
        setStatus(testStatus, "testFailed", {
          message: error?.message || "Unknown error",
        });
      } finally {
        testConnectionBtn.disabled = false;
      }
    }

    async function clearCachedDigests() {
      const all = await storage.get(null);
      const keys = Object.keys(all).filter((key) => key.startsWith("digest_"));
      if (keys.length) await storage.remove(keys);
      setStatus(dataStatus, "clearedDigests", { count: keys.length });
    }

    const vocabularyApi =
      typeof YTD_VOCABULARY !== "undefined" ? YTD_VOCABULARY : null;

    function filteredWordBook() {
      const query = String(wordBookSearch?.value || "").trim().toLowerCase();
      const kind = wordBookKind?.value || "all";
      return wordBookEntries.filter((entry) => {
        if (kind !== "all" && entry.kind !== kind) return false;
        if (!query) return true;
        return [entry.text, entry.meaning, entry.sentence, entry.videoTitle]
          .join(" ")
          .toLowerCase()
          .includes(query);
      });
    }

    function renderWordBook() {
      if (!wordBookList || !vocabularyApi) return;
      const visible = filteredWordBook();
      setStatus(wordBookCount, "wordBookCount", {
        shown: visible.length,
        total: wordBookEntries.length,
      });

      wordBookList.textContent = "";
      if (!visible.length) {
        if (!wordBookEntries.length) return;
        const empty = doc.createElement("p");
        empty.className = "help";
        empty.textContent = translate(currentLanguage, "wordBookEmpty");
        wordBookList.appendChild(empty);
        return;
      }

      // Newest first: the last thing saved is the thing being reviewed.
      for (const entry of [...visible].reverse()) {
        const row = doc.createElement("div");
        row.className = "wordbook-row";

        const main = doc.createElement("div");
        main.className = "wordbook-main";
        const text = doc.createElement("strong");
        text.textContent = entry.text;
        const kindTag = doc.createElement("span");
        kindTag.className = "wordbook-kind";
        kindTag.textContent = translate(
          currentLanguage,
          `wordBookKind${entry.kind.charAt(0).toUpperCase()}${entry.kind.slice(1)}`,
        );
        main.append(text, kindTag);
        if (entry.seenCount > 1) {
          const seen = doc.createElement("span");
          seen.className = "wordbook-seen";
          seen.textContent = translate(currentLanguage, "wordBookSeen", {
            count: entry.seenCount,
          });
          main.appendChild(seen);
        }

        row.appendChild(main);
        if (entry.meaning) {
          const meaning = doc.createElement("p");
          meaning.className = "wordbook-meaning";
          meaning.textContent = entry.meaning;
          row.appendChild(meaning);
        }
        if (entry.sentence) {
          const sentence = doc.createElement("p");
          sentence.className = "wordbook-sentence";
          sentence.textContent = entry.sentence;
          row.appendChild(sentence);
        }

        const footer = doc.createElement("div");
        footer.className = "wordbook-footer";
        const url = vocabularyApi.videoUrl(entry);
        if (url) {
          const link = doc.createElement("a");
          link.href = url;
          link.target = "_blank";
          link.rel = "noreferrer";
          link.textContent = `${entry.videoTitle || "YouTube"} · ${vocabularyApi.formatTimestamp(entry.timestamp)}`;
          footer.appendChild(link);
        } else if (entry.videoTitle) {
          const source = doc.createElement("span");
          source.textContent = entry.videoTitle;
          footer.appendChild(source);
        }
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.className = "wordbook-remove";
        remove.textContent = translate(currentLanguage, "wordBookRemove");
        remove.addEventListener("click", async () => {
          wordBookEntries = await vocabularyApi.removeIds(storage, entry.id);
          renderWordBook();
          setStatus(wordBookStatus, "wordBookRemoved");
        });
        footer.appendChild(remove);
        row.appendChild(footer);
        wordBookList.appendChild(row);
      }
    }

    async function loadWordBook() {
      if (!vocabularyApi) return;
      wordBookEntries = await vocabularyApi.read(storage);
      renderWordBook();
    }

    function downloadFile(text, filename, mimeType) {
      const blob = new root.Blob([text], { type: mimeType });
      const url = root.URL.createObjectURL(blob);
      const anchor = doc.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
    }

    function exportWordBook(format) {
      if (!vocabularyApi) return;
      // Export exactly what the filters are showing, so a single video or a
      // single type can be sent to Anki on its own.
      const entries = filteredWordBook();
      if (!entries.length) {
        setStatus(wordBookStatus, "wordBookExportEmpty");
        return;
      }
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "anki") {
        downloadFile(
          vocabularyApi.toAnkiTsv(entries),
          `youtube-digest-wordbook-${stamp}-anki.txt`,
          "text/tab-separated-values;charset=utf-8",
        );
      } else {
        downloadFile(
          vocabularyApi.toCsv(entries),
          `youtube-digest-wordbook-${stamp}.csv`,
          "text/csv;charset=utf-8",
        );
      }
      setStatus(wordBookStatus, "wordBookExported", { count: entries.length });
    }

    async function clearWordBook() {
      if (!vocabularyApi) return;
      if (!root.confirm(translate(currentLanguage, "clearWordBookConfirm"))) return;
      wordBookEntries = await vocabularyApi.clear(storage);
      renderWordBook();
      setStatus(wordBookStatus, "wordBookCleared");
    }

    async function clearNotes() {
      await storage.remove("ytd_notes");
      setStatus(dataStatus, "notesDeleted");
    }

    // The recording store is the one place local data can grow without a
    // ceiling, so the page reports what it is holding and offers a way out.
    function openPracticeDb() {
      return new Promise((resolve, reject) => {
        if (!root.indexedDB) {
          reject(new Error("IndexedDB unavailable"));
          return;
        }
        const request = root.indexedDB.open("youtube_digest_practice", 2);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("recordings")) {
            db.createObjectStore("recordings");
          }
          if (!db.objectStoreNames.contains("recordingMeta")) {
            db.createObjectStore("recordingMeta");
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }

    async function readRecordingUsage() {
      const db = await openPracticeDb();
      try {
        return await new Promise((resolve, reject) => {
          let count = 0;
          let bytes = 0;
          const request = db
            .transaction("recordingMeta")
            .objectStore("recordingMeta")
            .openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
              resolve({ count, bytes });
              return;
            }
            count += 1;
            bytes += Number(cursor.value?.size) || 0;
            cursor.continue();
          };
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    }

    async function renderRecordingUsage() {
      if (!recordingUsage) return;
      try {
        const { count, bytes } = await readRecordingUsage();
        setStatus(recordingUsage, "recordingUsage", {
          count,
          megabytes: (bytes / (1024 * 1024)).toFixed(1),
        });
      } catch (_error) {
        setStatus(recordingUsage, "recordingUsage", { count: 0, megabytes: "0.0" });
      }
    }

    async function clearRecordings() {
      try {
        const db = await openPracticeDb();
        await new Promise((resolve, reject) => {
          const transaction = db.transaction(
            ["recordings", "recordingMeta"],
            "readwrite",
          );
          transaction.objectStore("recordings").clear();
          transaction.objectStore("recordingMeta").clear();
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error);
        });
        db.close();
        setStatus(dataStatus, "recordingsCleared");
      } catch (_error) {
        setStatus(dataStatus, "recordingsClearFailed");
        return;
      }
      await renderRecordingUsage();
    }

    async function resetAllData() {
      const confirmed = root.confirm(
        translate(currentLanguage, "resetConfirm"),
      );
      if (!confirmed) return;

      await storage.clear();
      if (root.indexedDB) {
        await new Promise((resolve) => {
          const request = root.indexedDB.deleteDatabase(
            "youtube_digest_practice",
          );
          request.onsuccess = resolve;
          request.onerror = resolve;
          request.onblocked = resolve;
        });
      }
      await persistPreferredLanguage(storage, currentLanguage);
      await loadSettings();
      setStatus(dataStatus, "allDataDeleted");
      await renderRecordingUsage();
      await loadWordBook();
    }

    form.addEventListener("submit", saveSettings);
    testConnectionBtn.addEventListener("click", testConnection);
    // Switching providers replaces both fields; typing in them afterwards is
    // still respected, which is how a newer model id gets used.
    aiProviderSelect.addEventListener("change", () => {
      applyProviderPreset(aiProviderSelect.value, { overwriteFields: true });
      clearStatus(testStatus);
    });
    doc
      .getElementById("clearCacheBtn")
      .addEventListener("click", clearCachedDigests);
    wordBookSearch?.addEventListener("input", renderWordBook);
    wordBookKind?.addEventListener("change", renderWordBook);
    doc
      .getElementById("exportWordBookCsvBtn")
      ?.addEventListener("click", () => exportWordBook("csv"));
    doc
      .getElementById("exportWordBookAnkiBtn")
      ?.addEventListener("click", () => exportWordBook("anki"));
    doc
      .getElementById("clearWordBookBtn")
      ?.addEventListener("click", clearWordBook);
    doc
      .getElementById("clearRecordingsBtn")
      ?.addEventListener("click", clearRecordings);
    doc.getElementById("clearNotesBtn").addEventListener("click", clearNotes);
    doc.getElementById("resetBtn").addEventListener("click", resetAllData);
    for (const button of languageButtons) {
      button.addEventListener("click", async () => {
        const language = button.dataset.language;
        applyLanguage(language);
        await persistPreferredLanguage(storage, language);
      });
    }

    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", loadOptions, { once: true });
    } else {
      void loadOptions();
    }
  }

  return {
    COPY,
    detectLanguage,
    LANGUAGE_STORAGE_KEY,
    createStorageAdapter,
    normalizeLanguage,
    persistPreferredLanguage,
    readPreferredLanguage,
    translate,
    updateLanguageButtonState,
    initialize,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_OPTIONS;
}

if (typeof document !== "undefined") {
  YTD_OPTIONS.initialize();
}
