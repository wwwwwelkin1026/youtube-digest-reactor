/**
 * Shared interface language for the side panel.
 *
 * The settings page already had an English/中文 switch; this extends the same
 * preference to the side panel, which is where a learner actually spends their
 * time. Both read and write one key, so the choice follows the user around.
 *
 * When nothing has been chosen yet the browser's own language decides, so a
 * Chinese-speaking learner is not met with an English-only interface.
 */
var YTD_I18N = (() => {
  const LANGUAGE_STORAGE_KEY = "ytd_options_language";
  const SUPPORTED_LANGUAGES = new Set(["en", "zh-CN"]);

  const COPY = {
    en: {
      // Header and shell
      settingsButton: "Settings",
      settingsTitle: "Open youtube-digest-reactor settings",
      interfaceLanguage: "Interface language",
      contentLanguage: "Content language",
      translating: "Translating",
      modeOriginal: "Original",
      tabTranscript: "Transcript",
      tabOverview: "Overview",
      tabNotes: "Notes",
      tabPractice: "Practice",

      // Welcome / loading / error
      welcomeTitle: "Ready to Digest",
      welcomeDesc:
        "Navigate to a YouTube video and click the extension icon to get an AI-powered digest.",
      loadingTranscript: "Fetching transcript",
      loadingTranscriptSub: "Extracting captions from video...",
      errorTitle: "Error",
      errorGeneric: "Something went wrong.",
      tryAgain: "Try Again",
      noTranscriptTitle: "No transcript found",
      subtitleLoadFailed: "Could not load subtitles",

      // Transcript tab
      fullTranscript: "Full Transcript",
      copy: "Copy",
      copied: "Copied",
      export: "Export",
      searchPlaceholder: "Search words or phrases",
      searchLabel: "Search transcript",
      searchClear: "Clear transcript search",
      searchClearTitle: "Clear search",
      searchResults: "Search results",
      searchPrevious: "Previous transcript match",
      searchPreviousTitle: "Previous match (Shift + Enter)",
      searchNext: "Next transcript match",
      searchNextTitle: "Next match (Enter)",
      followPlayback: "Follow playback",
      practiceThisLine: "Practice",
      practiceThisLineTitle: "Practise this subtitle",

      // Overview tab
      chapters: "Chapters",
      chaptersPlaceholder: "Chapters will appear here",
      keyQuotes: "Key Quotes",
      quotesPlaceholder: "Quotes will be extracted when you view this tab...",

      // Notes tab
      savedNotes: "Saved Notes",
      notesThisVideo: "This Video",
      notesAll: "All Notes",
      notesIntro:
        'Move your mouse over the video and click Note to save a timestamped note, or press the "n" key while the video is focused.',

      // Practice tab
      practiceEmptyTitle: "Choose a line to practise",
      practiceEmptyDesc:
        "Open Transcript and use the Practice button beside any line.",
      useCurrentSubtitle: "Use current subtitle",
      practiceLine: "Practice line",
      choosePracticeLine: "Choose a practice line",
      previousLine: "Previous line",
      nextLine: "Next line",
      selectedLine: "Selected line",
      playOriginal: "Play original",
      repeatOn: "Repeat line: On",
      repeatOff: "Repeat line: Off",
      showSubtitles: "Show learning subtitles",
      hideSubtitles: "Hide learning subtitles",
      showSubtitlesTitle: "Show learning subtitles over the YouTube video",
      subtitlesOnHint:
        "Learning subtitles are visible over the YouTube video. Use Original, 中文, or 双语 at the top to switch their language.",
      subtitlesOffHint:
        "Show the selected Original, 中文, or 双语 learning subtitles directly over the YouTube video.",
      speed: "Speed",
      shadowAndCompare: "Shadow and compare",
      attemptCount: ({ count }) => `${count} attempt${count === 1 ? "" : "s"}`,
      record: "Record",
      stop: "Stop",
      playRecording: "Play recording",
      recordAgain: "Record again",
      speechOptIn:
        "Use Chrome speech recognition for an optional word-match score. Chrome may use an online speech service.",
      recordingsStayLocal: "Recording files stay in this browser.",
      recordingSaved:
        "Recording saved locally. Compare it with the original, then try again.",
      grantMicrophone: "Grant microphone access",
      microphoneFailed: ({ message }) =>
        `Could not open microphone access: ${message}`,
      addToReview: "Add to review",
      added: "Added",
      learningPoints: "Learning points",
      analyze: "Analyze",
      analysisIntro:
        "AI can identify useful words, natural chunks, and memorable lines.",
      analysisFinding: "Finding useful learning points…",
      analysisRunning: "Analyzing transcript…",
      analysisDone: "Click an item to add it to your review list.",
      analysisNeedsKey:
        "Add an AI API key in Settings to enable automatic learning points.",
      analysisFailed: ({ message }) => `Analysis unavailable: ${message}`,
      insightWords: "Useful words",
      insightChunks: "Natural chunks",
      insightQuotes: "Memorable lines",
      addToReviewList: "Add to review list",
      removeFromReviewList: "Remove from review list",
      hideItem: ({ text }) => `Hide "${text}"`,
      hideItemTitle: "Hide this item everywhere, in this and future videos",
      hiddenCount: ({ count }) =>
        `${count} item${count === 1 ? "" : "s"} hidden · `,
      showAllAgain: "Show all again",
      review: "Review",
      wordBook: "Word book",
      wordBookTitle: "Open the word book saved across all videos",
      exportMarkdown: "Export .md",
      statAttempts: "Attempts",
      statAvgMatch: "Avg match",
      statToReview: "To review",
      kindWord: "word",
      kindChunk: "chunk",
      kindQuote: "quote",
      kindLine: "Line",
      explainKind: ({ kind }) => `Explain ${kind}`,

      // Practice feedback
      pace: ({ pace, advice }) => `Pace: ${pace}. ${advice}`,
      recognized: ({ text }) => `Recognized: “${text}”`,
      checkWords: ({ words }) => `Check these words: ${words}`,
      paceSlower: "slower than the original",
      paceFaster: "faster than the original",
      paceClose: "close to the original pace",
      adviceNoRecognition:
        "Speech recognition was unavailable. Compare both recordings and focus on stress, linking, and the final consonants.",
      adviceStrong:
        "Strong match. Try once more at 1× speed and copy the speaker's stress and linking.",
      adviceGood:
        "Good start. Replay at 0.75×, then repeat the words that were not recognized.",
      adviceBreak:
        "Break the line into two chunks, practise slowly, then join them together.",
      adviceQuiet:
        "The recording contains long quiet sections; start speaking sooner and keep a steady breath.",
      adviceClipped:
        "The signal clipped; move slightly farther from the microphone.",
      recommendStart:
        "Start with one short line: listen twice, record once, then compare.",
      recommendSlow:
        "Next: practise one saved line at 0.75× and split it into two chunks before recording again.",
      recommendFast:
        "Next: repeat a saved line at 1× without looking at the subtitle, then check your wording.",
      recommendReview: ({ count }) =>
        `Next: revisit ${count} saved item${count === 1 ? "" : "s"} and use each in a new sentence.`,
      recommendRepeat:
        "Next: record the same line once more and aim to match its rhythm, not only the words.",
    },

    "zh-CN": {
      // 顶部与外壳
      settingsButton: "设置",
      settingsTitle: "打开 youtube-digest-reactor 设置",
      interfaceLanguage: "界面语言",
      contentLanguage: "内容语言",
      translating: "正在翻译",
      modeOriginal: "原文",
      tabTranscript: "字幕",
      tabOverview: "概览",
      tabNotes: "笔记",
      tabPractice: "跟读",

      // 欢迎 / 加载 / 错误
      welcomeTitle: "准备开始",
      welcomeDesc: "打开一个 YouTube 视频页面，再点击扩展图标即可生成学习资料。",
      loadingTranscript: "正在获取字幕",
      loadingTranscriptSub: "正在从视频中提取字幕…",
      errorTitle: "出错了",
      errorGeneric: "出现了一些问题。",
      tryAgain: "重试",
      noTranscriptTitle: "未找到字幕",
      subtitleLoadFailed: "无法加载字幕",

      // 字幕页
      fullTranscript: "完整字幕",
      copy: "复制",
      copied: "已复制",
      export: "导出",
      searchPlaceholder: "搜索单词或短语",
      searchLabel: "搜索字幕",
      searchClear: "清除字幕搜索",
      searchClearTitle: "清除搜索",
      searchResults: "搜索结果",
      searchPrevious: "上一个匹配",
      searchPreviousTitle: "上一个匹配（Shift + Enter）",
      searchNext: "下一个匹配",
      searchNextTitle: "下一个匹配（Enter）",
      followPlayback: "跟随播放",
      practiceThisLine: "跟读",
      practiceThisLineTitle: "跟读这句字幕",

      // 概览页
      chapters: "章节",
      chaptersPlaceholder: "章节将显示在这里",
      keyQuotes: "重点引用",
      quotesPlaceholder: "打开此标签页后将提取重点引用…",

      // 笔记页
      savedNotes: "已保存的笔记",
      notesThisVideo: "当前视频",
      notesAll: "全部笔记",
      notesIntro:
        "把鼠标移到视频上并点击 Note 即可保存带时间戳的笔记；视频获得焦点时也可以直接按 “n” 键。",

      // 跟读页
      practiceEmptyTitle: "选择一句来跟读",
      practiceEmptyDesc: "打开「字幕」标签，点击任意一句旁边的「跟读」按钮。",
      useCurrentSubtitle: "使用当前字幕",
      practiceLine: "跟读句子",
      choosePracticeLine: "选择要跟读的句子",
      previousLine: "上一句",
      nextLine: "下一句",
      selectedLine: "已选择",
      playOriginal: "播放原声",
      repeatOn: "循环本句：开",
      repeatOff: "循环本句：关",
      showSubtitles: "显示学习字幕",
      hideSubtitles: "隐藏学习字幕",
      showSubtitlesTitle: "在 YouTube 视频画面上显示学习字幕",
      subtitlesOnHint:
        "学习字幕已显示在视频画面上。用顶部的「原文 / 中文 / 双语」切换它的语言。",
      subtitlesOffHint:
        "把当前选择的原文、中文或双语学习字幕直接显示在 YouTube 视频画面上。",
      speed: "速度",
      shadowAndCompare: "跟读与对比",
      attemptCount: ({ count }) => `${count} 次练习`,
      record: "录音",
      stop: "停止",
      playRecording: "播放录音",
      recordAgain: "重新录音",
      speechOptIn:
        "使用 Chrome 语音识别获得可选的单词匹配评分。Chrome 可能会使用在线语音服务。",
      recordingsStayLocal: "录音文件只保存在这个浏览器中。",
      recordingSaved: "录音已保存在本地。和原声对比一下，然后再试一次。",
      grantMicrophone: "授予麦克风权限",
      microphoneFailed: ({ message }) => `无法获取麦克风权限：${message}`,
      addToReview: "加入复习",
      added: "已加入",
      learningPoints: "学习点",
      analyze: "分析",
      analysisIntro: "AI 可以从字幕中找出实用单词、地道搭配和值得记住的句子。",
      analysisFinding: "正在寻找有价值的学习点…",
      analysisRunning: "正在分析字幕…",
      analysisDone: "点击词条即可加入复习列表。",
      analysisNeedsKey: "在「设置」中填写 AI API Key 后即可自动生成学习点。",
      analysisFailed: ({ message }) => `无法分析：${message}`,
      insightWords: "实用单词",
      insightChunks: "地道搭配",
      insightQuotes: "值得记住的句子",
      addToReviewList: "加入复习列表",
      removeFromReviewList: "从复习列表移除",
      hideItem: ({ text }) => `隐藏「${text}」`,
      hideItemTitle: "在当前和以后的视频中都不再显示这一项",
      hiddenCount: ({ count }) => `已隐藏 ${count} 项 · `,
      showAllAgain: "全部恢复",
      review: "复习",
      wordBook: "生词本",
      wordBookTitle: "打开跨视频保存的生词本",
      exportMarkdown: "导出 .md",
      statAttempts: "练习次数",
      statAvgMatch: "平均匹配",
      statToReview: "待复习",
      kindWord: "单词",
      kindChunk: "搭配",
      kindQuote: "句子",
      kindLine: "句子",
      explainKind: ({ kind }) => `解释这个${kind}`,

      // 跟读反馈
      pace: ({ pace, advice }) => `语速：${pace}。${advice}`,
      recognized: ({ text }) => `识别结果：“${text}”`,
      checkWords: ({ words }) => `注意这些词：${words}`,
      paceSlower: "比原声慢",
      paceFaster: "比原声快",
      paceClose: "和原声节奏接近",
      adviceNoRecognition:
        "本次没有使用语音识别。请对比两段录音，重点关注重音、连读和词尾辅音。",
      adviceStrong: "匹配度很高。再用 1× 速度录一次，模仿说话人的重音和连读。",
      adviceGood: "开头不错。用 0.75× 速度重听，再把没被识别出来的词重复几遍。",
      adviceBreak: "把这句话拆成两段，先慢速练习，再连起来。",
      adviceQuiet: "录音中有较长的静音段：请更早开口，并保持呼吸平稳。",
      adviceClipped: "音量过载出现削波：请离麦克风稍远一些。",
      recommendStart: "先从一句短句开始：听两遍，录一次，然后对比。",
      recommendSlow: "下一步：用 0.75× 速度练习一句已保存的句子，先拆成两段再录。",
      recommendFast: "下一步：不看字幕，用 1× 速度重复一句已保存的句子，然后核对用词。",
      recommendReview: ({ count }) =>
        `下一步：复习 ${count} 条已保存的内容，并各造一个新句子。`,
      recommendRepeat: "下一步：把同一句再录一次，这次重点对齐节奏，而不只是单词。",
    },
  };

  function normalizeLanguage(language) {
    return SUPPORTED_LANGUAGES.has(language) ? language : "en";
  }

  /** Falls back to the browser's own language before defaulting to English. */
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

  function translate(language, key, params = {}) {
    const normalized = normalizeLanguage(language);
    const value = COPY[normalized][key] ?? COPY.en[key] ?? "";
    return typeof value === "function" ? value(params) : value;
  }

  async function readLanguage(storage, navigatorLike) {
    try {
      const stored = await storage.get(LANGUAGE_STORAGE_KEY);
      const saved = stored?.[LANGUAGE_STORAGE_KEY];
      if (SUPPORTED_LANGUAGES.has(saved)) return saved;
    } catch {
      // Fall through to detection when storage is unavailable.
    }
    return detectLanguage(navigatorLike);
  }

  async function persistLanguage(storage, language) {
    const normalized = normalizeLanguage(language);
    await storage.set({ [LANGUAGE_STORAGE_KEY]: normalized });
    return normalized;
  }

  /**
   * Applies the copy table to a document. Elements opt in by attribute, so
   * markup stays readable and nothing needs a per-element wiring step.
   */
  function applyDom(doc, language) {
    const normalized = normalizeLanguage(language);
    const rules = [
      ["data-i18n", (element, text) => { element.textContent = text; }],
      ["data-i18n-html", (element, text) => { element.innerHTML = text; }],
      ["data-i18n-title", (element, text) => element.setAttribute("title", text)],
      [
        "data-i18n-aria-label",
        (element, text) => element.setAttribute("aria-label", text),
      ],
      [
        "data-i18n-placeholder",
        (element, text) => element.setAttribute("placeholder", text),
      ],
    ];
    for (const [attribute, apply] of rules) {
      for (const element of doc.querySelectorAll(`[${attribute}]`)) {
        const key = element.getAttribute(attribute);
        if (!key) continue;
        // Parameterised entries need values the markup cannot supply; those
        // elements are filled in by the code that has the numbers.
        if (typeof COPY[normalized][key] === "function") continue;
        apply(element, translate(normalized, key));
      }
    }
    if (doc.documentElement) doc.documentElement.lang = normalized;
    return normalized;
  }

  return {
    LANGUAGE_STORAGE_KEY,
    SUPPORTED_LANGUAGES,
    COPY,
    normalizeLanguage,
    detectLanguage,
    translate,
    readLanguage,
    persistLanguage,
    applyDom,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTD_I18N;
}
