/**
 * Shared, non-secret configuration helpers.
 *
 * API keys are stored in chrome.storage.local by options.js. This file contains
 * the provider catalogue, defaults, and validation only, so it is safe to
 * publish.
 */
var YTD_SETTINGS = (() => {
  const STORAGE_KEY = "ytd_settings";
  // Bumped when the stored shape changes in a way that needs a migration.
  // Records without a version predate user-configurable endpoints.
  const SCHEMA_VERSION = 2;

  // Every provider below speaks the OpenAI-compatible `/chat/completions`
  // protocol, so one request path serves all of them. `model` values are
  // starting points only: the settings page keeps them editable so a newly
  // released model never requires a code change.
  const PROVIDERS = Object.freeze({
    doubao: Object.freeze({
      id: "doubao",
      label: "火山方舟 豆包 (Volcano Ark)",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seed-2-0-lite-260215",
      keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apikey",
      jsonMode: true,
      // Ark defaults to emitting reasoning traces; product features need
      // bounded latency instead. No other provider accepts this field.
      disableThinking: true,
    }),
    deepseek: Object.freeze({
      id: "deepseek",
      label: "DeepSeek",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      keyUrl: "https://platform.deepseek.com/api_keys",
      jsonMode: true,
      disableThinking: false,
    }),
    qwen: Object.freeze({
      id: "qwen",
      label: "通义千问 (阿里云百炼)",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus",
      keyUrl: "https://bailian.console.aliyun.com/?tab=model#/api-key",
      jsonMode: true,
      disableThinking: false,
    }),
    zhipu: Object.freeze({
      id: "zhipu",
      label: "智谱 GLM",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      model: "glm-4-plus",
      keyUrl: "https://bigmodel.cn/usercenter/apikeys",
      jsonMode: true,
      disableThinking: false,
    }),
    moonshot: Object.freeze({
      id: "moonshot",
      label: "Moonshot Kimi",
      baseUrl: "https://api.moonshot.cn/v1",
      model: "moonshot-v1-8k",
      keyUrl: "https://platform.moonshot.cn/console/api-keys",
      jsonMode: true,
      disableThinking: false,
    }),
    siliconflow: Object.freeze({
      id: "siliconflow",
      label: "硅基流动 (SiliconFlow)",
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "deepseek-ai/DeepSeek-V3",
      keyUrl: "https://cloud.siliconflow.cn/account/ak",
      jsonMode: true,
      disableThinking: false,
    }),
    openai: Object.freeze({
      id: "openai",
      label: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      keyUrl: "https://platform.openai.com/api-keys",
      jsonMode: true,
      disableThinking: false,
    }),
    custom: Object.freeze({
      id: "custom",
      label: "自定义 (OpenAI 兼容端点)",
      baseUrl: "",
      model: "",
      keyUrl: "",
      jsonMode: true,
      disableThinking: false,
    }),
  });

  const PROVIDER_IDS = Object.freeze(Object.keys(PROVIDERS));

  const DEFAULTS = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    provider: "doubao",
    aiApiKey: "",
    aiBaseUrl: PROVIDERS.doubao.baseUrl,
    aiModel: PROVIDERS.doubao.model,
  });

  function getProvider(id) {
    return PROVIDERS[id] || PROVIDERS[DEFAULTS.provider];
  }

  /**
   * Accepts a user-typed API root and returns a normalized origin+path with no
   * trailing slash, or "" when it is unusable.
   *
   * Plain http is refused except on the loopback host, which keeps local
   * OpenAI-compatible servers (Ollama, LM Studio) usable without weakening
   * transport security for real remote endpoints.
   */
  function sanitizeBaseUrl(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    let url;
    try {
      url = new URL(trimmed);
    } catch (_error) {
      return "";
    }
    const isLoopback =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
      return "";
    }
    // Callers append "/chat/completions", so accept a full endpoint pasted from
    // provider docs rather than silently building a doubled path.
    let path = url.pathname.replace(/\/+$/, "");
    path = path.replace(/\/chat\/completions$/, "");
    return `${url.origin}${path}`;
  }

  function normalize(input = {}) {
    const source = input && typeof input === "object" ? input : {};
    const providerId = Object.hasOwn(PROVIDERS, source.provider)
      ? source.provider
      : DEFAULTS.provider;
    const provider = PROVIDERS[providerId];
    return {
      schemaVersion: SCHEMA_VERSION,
      provider: providerId,
      aiApiKey:
        typeof source.aiApiKey === "string" ? source.aiApiKey.trim() : "",
      aiBaseUrl: sanitizeBaseUrl(source.aiBaseUrl) || provider.baseUrl,
      aiModel:
        (typeof source.aiModel === "string" ? source.aiModel.trim() : "") ||
        provider.model,
    };
  }

  /**
   * Pre-v2 records could hold a credential for a provider that was retired at
   * the time, and some of those ids ("deepseek", "custom") are valid again now.
   * The stored schema version — not the provider id — is what distinguishes a
   * deliberate new setting from a stale one, so unversioned records for
   * anything but the long-standing default are reset rather than trusted.
   */
  function migrateLegacySettings(input = {}) {
    const source = input && typeof input === "object" ? input : {};
    const removedRetiredTranscriptKey = Object.hasOwn(source, "supadataApiKey");
    const isVersioned = Number(source.schemaVersion) >= SCHEMA_VERSION;
    const carriesRetiredCredential =
      !isVersioned && source.provider !== DEFAULTS.provider;

    if (carriesRetiredCredential) {
      return {
        settings: normalize({ provider: DEFAULTS.provider }),
        migrated: true,
        credentialCleared: true,
      };
    }
    return {
      settings: normalize(source),
      // Stamping the schema version onto an older record is a silent rewrite,
      // not something to warn the user about.
      migrated: removedRetiredTranscriptKey || !isVersioned,
      credentialCleared: false,
    };
  }

  function chatCompletionsUrl(settings) {
    const baseUrl =
      sanitizeBaseUrl(settings?.aiBaseUrl) || DEFAULTS.aiBaseUrl;
    return `${baseUrl}/chat/completions`;
  }

  /** Origin pattern for chrome.permissions, or "" when the URL is unusable. */
  function originPattern(baseUrl) {
    const sanitized = sanitizeBaseUrl(baseUrl);
    if (!sanitized) return "";
    return `${new URL(sanitized).origin}/*`;
  }

  function canonicalYouTubeUrl(videoId) {
    const normalized = String(videoId || "").trim();
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(normalized)) {
      throw new Error("Invalid YouTube video ID.");
    }
    return `https://www.youtube.com/watch?v=${normalized}`;
  }

  return {
    STORAGE_KEY,
    SCHEMA_VERSION,
    PROVIDERS,
    PROVIDER_IDS,
    DEFAULTS,
    getProvider,
    sanitizeBaseUrl,
    normalize,
    migrateLegacySettings,
    // Compatibility alias for older background/options bundles during reload.
    migrateLegacyCustom: migrateLegacySettings,
    chatCompletionsUrl,
    originPattern,
    canonicalYouTubeUrl,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_SETTINGS;
}
