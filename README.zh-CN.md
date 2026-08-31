# youtube-digest-reactor

[English](README.md) | [简体中文](README.zh-CN.md)

把每个 YouTube 视频变成一份可以深入学习的资料。youtube-digest-reactor 把字幕、双语翻译、跟读练习、AI 学习建议和时间戳笔记放进同一个 Chrome 侧边栏，让你可以持续学习视频中的知识和语言，同时不丢失原视频上下文。

- 把零碎字幕变成清晰、可搜索的学习资料。
- 查看原文、简体中文翻译，或中英双语对照字幕来学习语言。
- 通过 AI 概览、章节、重点引用和选中文本讲解建立系统理解。
- 点击字幕、概览或笔记中的时间戳，快速跳转到对应位置。
- 保存自动润色的时间戳笔记，方便之后复习。
- 重复当前句、直接切换上一句或下一句、变速播放、本地录音、对比原声，并建立复习列表。
- 在播放器上直接显示英文、中文或双语沉浸式字幕。
- 把保存的生词、搭配和句子汇总到跨视频的生词本，并导出为 CSV 或 Anki 卡片。
- 界面支持中文和英文，可在侧边栏顶部或设置页随时切换。
- 直接读取当前 YouTube 页面中的原生字幕，AI 功能保持可选，最近的学习数据保存在 Chrome 本地。

youtube-digest-reactor 是一个通过 GitHub 本地安装的开源项目。原生字幕功能不需要字幕服务账号或 API Key；可选的 AI 功能使用你自己的 API Key 调用你所选择的 AI 服务商。目前没有上架 Chrome 应用商店，也没有开发者运营的服务器。

## 项目来源与致谢

youtube-digest-reactor 是 [zarazhangrui/youtube-digest](https://github.com/zarazhangrui/youtube-digest)（作者 Zara Zhang，MIT 许可）的个人 Remix 版本。原始版权声明完整保留在 [LICENSE](LICENSE) 中。本 Fork 包含自己的改动，与上游作者没有从属关系，也未获得上游的背书或支持。请不要把本 Fork 的问题反馈到上游仓库。

## v1.8.0 更新

这一版的重点是修复字幕获取。播放器的字幕请求改用 `PerformanceObserver` 捕获，不再依赖只保留 250 条记录的 `performance.getEntriesByType("resource")`——视频播放时每个媒体分片都会占用一条，缓冲区几秒内就被填满，字幕请求随即被丢弃，这正是「有时能用、有时提示无字幕」的主要原因。此外，重选字幕轨前先清空当前选择，强制播放器真正发出一次网络请求；语言匹配改为比较主语言，`en`、`en-US`、`en-GB` 不再互斥；递归搜索 `/next` 响应中的全部 `getTranscriptEndpoint` 并在失败时重试一次；直连文字稿接口时同时尝试自动字幕和作者上传字幕两种参数；视频确实没有字幕时如实提示，不再误报「视频已切换」。学习功能方面，每个学习点右侧新增 `×` 可永久隐藏，隐藏名单跨视频生效并同时作用于字幕高亮、复习列表和导出文档，底部可「全部恢复」；点击词条改为开关，一次加入复习列表，再点一次移出。保存学习点时会一并记录原句、视频标题和时间戳，汇入新的跨视频**生词本**，可在设置页搜索、按类型筛选、逐条删除，并导出为 CSV（含 UTF-8 BOM，Excel 可直接读取中文）或 Anki 卡片（正面单词，背面释义、原句和带时间戳的视频链接）；`Export .md` 不再附带完整字幕全文。跟读录音也不再永久堆积：练习记录被截断时同步删除对应音频，总量上限为 200 条 / 100 MB 并按时间淘汰最旧，练习记录过期后清理残留的孤儿录音；设置页显示当前录音占用并可一键删除，删除录音不影响练习记录和评分。字幕翻译批次从 3 段提高到 12 段并允许 2 个请求并发，首屏预加载从 6 次串行降为 2 次并发。最后，侧边栏新增中英切换，与设置页共用同一个偏好，未选择过时按浏览器语言判断；跟读反馈改为保存消息键而非成品文案，切换语言后此前录制的反馈也会以新语言显示。

## 1.7 系列的既往更新

1.7 系列将插件更名为 `youtube-digest-reactor`，并把侧边栏、设置页、麦克风授权页、播放器控件、学习高亮和扩展图标统一为低饱和浅粉白视觉体系。播放器中的字幕层改造成半透明窗口：顶部 Move 区域用于移动，四条边和四个角均可缩放，尺寸、位置和字号按视频分别记忆；视频播放时自动收起为纯字幕状态，鼠标移入或暂停后再显示各项控件。Practice 入口移到字幕工具栏，旁边是与 Practice 页同步的调速按键；中文字幕改为按当前播放位置批量预加载，让双语字幕更容易跟上视频进度。字幕获取也在这一系列中变得更稳健：请求超时后自动切换到下一种读取方式，而不是一直停在“Fetching transcript”；当页面 Performance API 中拿不到播放器发出的受保护字幕 URL 时，通过 Chrome 的只读请求观察作为第二条恢复路径；当 `/next` 不再返回文字稿面板参数时，直接调用 YouTube 内置 `get_transcript` 接口作为后备；字幕段改为在新旧响应包装层中递归解析；确实没有原生字幕的视频会如实提示，不再一律报成受保护请求失败。

## 之前的学习功能更新

- 新增结构化单词和 chunk 解释，优先显示英文释义、用法、相关词形或搭配以及更多例句。
- 中文帮助默认折叠，只有点击“中文解释”后才会显示。
- 自动识别和手动收藏的单词或 chunk 会成为简约的可交互高亮；悬浮显示柔和色块，点击可选择解释、练习所在句或加入复习。

- 用“上一句”和“下一句”替代手动 A-B 时间输入，自动使用每句字幕已经对齐的起止时间。
- 重命名播放器字幕按钮，并明确说明它会把当前选择的原文、中文或双语学习字幕覆盖到视频画面上。

- 使用独立的一次性授权窗口规避 Chrome 侧边栏不显示麦克风提示的问题，并在权限被阻止时提供明确的恢复入口。

- 新增 Practice 标签，支持重复当前句、上一句和下一句切换、五档变速、浏览器本地录音、原声和录音回放、再次录音、加入复习与基础统计。
- 新增播放器沉浸式英文、中文和双语字幕，可从当前播放器字幕直接进入 Practice。
- 可手动收藏生词和 chunk，也可让豆包从原字幕中自动识别生词、地道搭配与金句。
- 提供本地语速、静音和麦克风削波反馈；Chrome 单词匹配语音识别默认关闭，主动开启后可能使用 Chrome 的在线语音服务。
- 根据练习记录生成复习建议，并导出包含生词、chunk、金句、跟读问题和完整字幕的英语精读 Markdown 文档。

## 之前的字幕改进

- 优先读取 YouTube 内置“显示文字稿”面板使用的结构化字幕接口，再将受 PoToken 保护的 timedtext 下载作为后备。
- 即使 YouTube 播放器正在显示翻译字幕，复用 PoToken 请求时也会移除 `tlang`，确保 Transcript 保存视频原文。旧摘要缓存会自动刷新，已保存笔记不受影响。
- 复用当前 YouTube 播放器已经成功发出的会话字幕请求，兼容需要 PoToken 验证的原生字幕。
- 在当前 YouTube 页面环境中请求原生字幕，保留登录 Cookie 和访客状态，并把原始 JSON 错误替换成可操作的提示。
- 所有可选 AI 功能改用火山方舟上的豆包 Seed 2.0 Lite，不再使用 DeepSeek。
- 直接从当前 YouTube 页面读取原生字幕，不再依赖 Supadata 或其他字幕服务 Key。
- 不填写 AI Key 也可以阅读、搜索、复制、导出字幕，按时间戳跳转，并保存准确选中的字幕原文。
- 搜索字幕中的单词或短语，并依次查看所有匹配位置。
- 在 Transcript、Overview 和 Notes 中共用 Original、中文和双语设置。新视频默认保持 Original，不会自动消耗翻译 token。
- 只翻译当前可见的 Overview 和 Notes 内容，并通过小批次渐进显示和缓存结果。
- 选中字幕后，可以直接讲解内容或保存带时间戳的笔记。
- 页面跳转后保留字幕阅读位置，并在离开 YouTube 视频页面时自动关闭侧边栏。

## 让你的编程 Agent 帮你安装

你不需要看懂代码，也不需要会使用命令行。把下面这段话发送给你的编程 Agent：

> 请把这个项目下载或克隆到我选择的长期保留文件夹，告诉我准确的完整路径，并让 Chrome“加载已解压的扩展程序”使用同一个文件夹。如果我在第一次安装时需要位置建议，可以推荐 macOS 或 Linux 上的 `~/Documents/youtube-digest-reactor`，或 Windows 上的 `%USERPROFILE%\Documents\youtube-digest-reactor`，但不要假设我一定使用这些路径。请用简单易懂的语言一步一步指导我完成安装和配置。https://github.com/wwwwwelkin1026/youtube-digest-reactor

你的 Agent 应该帮你：

1. 先询问你想把项目长期保存在哪里，再下载或克隆到那里，并告诉你准确的完整路径。如果你需要建议，可以推荐 macOS 或 Linux 上的 `~/Documents/youtube-digest-reactor`，或 Windows 上的 `%USERPROFILE%\Documents\youtube-digest-reactor`。
2. 说明原生字幕功能不需要 API Key；如果你需要 AI 功能，再打开下方火山方舟官方页面指导你创建账号。
3. 指导你在 Chrome 中通过“加载已解压的扩展程序”选择你刚才确定的那个准确项目文件夹。
4. 告诉你应该在扩展“设置”页面哪个位置选择 AI 服务商并填写可选的 API Key。
5. 打开一个带字幕的 YouTube 视频，确认字幕和翻译功能可以使用。

安装后请让这个文件夹留在原位。如果移动或删除它，Chrome 中加载的本地扩展会失效，需要从新的长期存放位置重新加载。

不要把 API Key 发送到 AI 对话、源代码、截图或公开消息中。可选的 AI 服务商 API Key 请你自己在 youtube-digest-reactor 设置页面直接填写。编程 Agent 可以告诉你填写位置，但不需要看到 Key。

## 手动安装

如果你想自己操作：

1. 打开 [github.com/wwwwwelkin1026/youtube-digest-reactor](https://github.com/wwwwwelkin1026/youtube-digest-reactor)。
2. 点击 **Code**，再选择 **Download ZIP**。
3. 选择一个长期保留的文件夹，并把项目解压到这里。可选建议是 macOS 或 Linux 上的 `~/Documents/youtube-digest-reactor`，或 Windows 上的 `%USERPROFILE%\Documents\youtube-digest-reactor`。你也可以使用其他文件夹。
4. 在 Chrome 地址栏打开 `chrome://extensions`。
5. 打开右上角的“开发者模式”。
6. 点击“加载已解压的扩展程序”。
7. 选择你刚才确定的那个准确项目文件夹，其中必须包含 `manifest.json`。
8. 如果需要，可以在 Chrome 扩展菜单中固定 youtube-digest-reactor。

这是一个本地加载的扩展，不会自动更新。下载新版或让 Agent 修改代码后，请在 `chrome://extensions` 中找到 youtube-digest-reactor 并点击“重新加载”，然后刷新已经打开的 YouTube 页面。如果移动或删除源代码文件夹，Chrome 中加载的扩展会失效，需要从新的位置重新加载。

## 可选的 AI 设置

阅读、搜索、复制、导出原生字幕，点击时间戳跳转，以及保存准确选中的字幕原文，都不需要 API Key。youtube-digest-reactor 会读取当前 YouTube 播放器已经公开的字幕轨道信息，并直接向 YouTube 请求这条原生字幕。

只有需要概览、内容讲解、简体中文翻译和自动润色笔记时，才需要选择服务商并添加 **API Key**。

### 选择 AI 服务商并获取 API Key

在侧边栏中打开 **Settings**。你也可以在 `chrome://extensions` 的 youtube-digest-reactor 卡片中打开扩展选项。

1. 在 **服务商** 下拉框中选择一个厂商，对应的 **接口地址** 和 **模型** 会自动填入，两个字段都可以手动修改。
2. 在该厂商的控制台创建 API Key —— 输入框旁边的 **获取 API Key** 链接会直接跳转过去。
3. 立即复制 Key。厂商通常只会完整显示一次。
4. 把 Key 粘贴到 **API Key**，然后点击 **保存设置**。
5. 首次保存火山方舟以外的服务商时，Chrome 会弹出权限提示，请选择「允许」，否则扩展无法访问该接口地址。
6. 点击 **测试连接**，确认 Key、接口地址和模型可以正常配合工作。

Key 只能粘贴到这个设置输入框中。不要把 Key 发送到 AI 对话、项目文件、截图或公开消息中。

#### 支持的服务商

| 服务商 | 接口地址 | 默认模型 |
| --- | --- | --- |
| 火山方舟（豆包） | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seed-2-0-lite-260215` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 通义千问（阿里云百炼） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-plus` |
| Moonshot Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 硅基流动 | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V3` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| 自定义 | 自行填写 | 自行填写 |

所有服务商都通过 OpenAI 兼容协议 `POST {接口地址}/chat/completions` 调用，因此 **自定义** 可以接入任意兼容该协议的网关，也包括运行在 `localhost` 上的本地服务。模型字段是自由文本：想用同一厂商的新模型，直接填写模型 id 即可，无需改动代码。

调用火山方舟时会使用非思考模式，以获得更快、更稳定的交互；这个厂商专有参数不会发送给其他服务商。接口地址必须使用 `https`（`localhost` 除外）。

可选的 API Key 和设置保存在你设备上的 Chrome 扩展本地存储中。

## 使用 youtube-digest-reactor

1. 打开一个有字幕的普通 YouTube 视频页面。
2. 点击 youtube-digest-reactor 扩展图标，打开侧边栏。
3. 阅读带时间戳的字幕，或选择 **Original**、**中文**、**双语**。
4. 打开 **Overview**，查看 AI 生成的章节和重点引用。
5. 选中字幕，获取 AI 内容讲解。
6. 从播放器或重点引用中保存笔记，之后可以在 **Notes** 中查看。

## 当前支持范围

- Chrome 116 或更高版本。
- 标准的 `youtube.com/watch` 视频页面。
- 当前 YouTube 播放器公开的原生字幕。youtube-digest-reactor 会依次优先选择人工英文字幕、自动英文字幕和其他可用原生语言。
- 原文、简体中文和双语对照字幕。
- AI 概览、选中文本讲解、翻译和自动润色笔记。
- 本地笔记，以及最近字幕、概览和翻译的本地缓存。
- 跨视频生词本，支持导出 CSV 和 Anki。
- 中文和英文界面。
- 发布版本的所有 AI 功能都使用 Doubao Seed 2.0 Lite。其他服务需要修改本地代码，不属于发布版本的支持范围。

Shorts、直播、私密视频、受访问限制的视频，以及没有原生字幕的视频可能无法使用。目前没有测试 Firefox、Safari、移动浏览器或其他 Chromium 浏览器。

youtube-digest-reactor 不会在没有原生字幕时请求 AI 生成转录，也不会在本地转录音频。直接读取字幕依赖 YouTube 播放页面的内部播放器数据，并不是稳定的公开字幕 API；如果 YouTube 修改页面实现，后续版本可能需要同步维护。

## 用编程 Agent 改造成自己的版本

这是一个个人 Remix 项目，不接受上游 Issue 或 Pull Request。如果功能出错，或者你想增加新功能，请下载或 Fork 自己的副本，再让你的编程 Agent 帮你修复、改造和个性化。

youtube-digest-reactor 使用原生 HTML、CSS 和 JavaScript，没有构建步骤，很适合用编程 Agent 做个人项目。你可以尝试：

- 增加更多翻译语言，并让每个人选择自己的学习语言。
- 为课程、访谈、教程、测评或研究视频增加自定义总结模板。
- 增加生词本，保存单词、原句、解释和视频时间戳。
- 把笔记和生词导出到 Markdown、CSV、Anki 或其他学习工具。
- 增加个人主题筛选，只突出与你目标相关的章节。
- 增加本地模型选项，获得不同的隐私和成本方案。
- 改善键盘操作、字体大小和高对比度等无障碍体验。

请让 Agent 保留用户自带 API Key 的模式，不要把秘密写入源代码，并运行下方检查。分享自己的版本前，也要在真实视频上测试。

更换 AI 服务商或模型已经不需要改代码：直接在设置页选择即可，或者选「自定义」填入任意 OpenAI 兼容的接口地址。详见[选择 AI 服务商并获取 API Key](#选择-ai-服务商并获取-api-key)。

## 隐私和数据流向

youtube-digest-reactor 会在扩展中读取字幕，并在需要时直接向可选服务商发送请求：

1. 从当前 YouTube 播放器读取原生字幕轨道信息，并直接向 YouTube 请求选中的字幕轨道。
2. 只有当你使用 AI 功能时，才把字幕和相关视频信息发送给 Doubao。
3. 翻译或讲解等功能只发送当前需要的内容，例如选中的文本和上下文，或少量字幕分段。
4. 可选的 AI Key、设置、笔记、生词本、练习记录和最近缓存保存在 Chrome 本地。跟读录音保存在浏览器的 IndexedDB 中，并受 200 条 / 100 MB 上限约束，随时可以在设置页删除。

youtube-digest-reactor 没有账号系统、广告、分析统计或行为追踪。YouTube 以及使用 AI 功能时的 Doubao 会按照各自的条款和隐私政策处理数据。详情请查看 [PRIVACY.md](PRIVACY.md)。

## 常见问题

### YouTube 视频页面没有显示 Digest 按钮

- 在 `chrome://extensions` 中找到 youtube-digest-reactor，点击“重新加载”，然后刷新 YouTube 页面。
- 确认当前页面是标准 `https://www.youtube.com/watch?...` 页面，而不是 Shorts、嵌入页面或直播页面。
- 当前版本会在 YouTube 响应式操作栏变化时自动重新定位按钮。页面加载完成后可以稍等片刻。
- 如果你使用的是较早下载的版本，可以先横向调整一次 YouTube 窗口宽度让按钮出现，然后下载最新版，这样之后不再需要调整窗口。
- 如果按钮仍然没有出现，让你的编程 Agent 在这个具体视频页面检查 content script。

### 侧边栏无法打开

- 确认你打开的是标准 `https://www.youtube.com/watch?...` 页面。
- 在 `chrome://extensions` 中确认 youtube-digest-reactor 已启用，并点击“重新加载”。
- 重新加载扩展后，刷新 YouTube 页面。
- 如果问题仍然存在，让你的编程 Agent 检查扩展。

### AI 功能提示需要设置

- 原生字幕功能不需要设置。只有使用 AI 功能时，才需要在 **Settings** 中选择服务商并保存 API Key。
- 默认已选中火山方舟（豆包），原有配置可以继续使用。你随时可以修改 **服务商**、**接口地址** 或 **模型**。
- 如果设置提示旧 AI 服务已移除，请重新选择服务商并填写 API Key。旧 AI Key 已安全清除，避免被错误发送给其他服务。

### 找不到字幕

- 确认视频是公开的，并且有原生字幕。
- 重新加载扩展后刷新 YouTube 页面，确保 content script 和播放器状态都是最新的。
- 如果 YouTube 还没有公开字幕轨道，可以先在播放器里打开一次字幕，再点击重试。
- v1.8.0 修复了长时间播放后字幕请求被浏览器性能缓冲区丢弃的问题。如果你用的是更早的版本，请先更新。

youtube-digest-reactor 不会自动改用 AI 生成字幕。

### AI 请求失败

- 先在设置页点击 **测试连接**，它会直接显示服务商返回的错误信息。
- `401` 或 `403` 通常表示所配置服务商的 API Key 或账号权限有问题。
- `429` 通常表示达到了服务商的限速或消费上限。
- 确认 Key 来自你所选服务商的控制台，并且账号有可用额度。
- 检查 **接口地址** 和 **模型** 是否与该服务商匹配，以及 Chrome 是否已授权访问该接口地址。

不要在对话、截图或日志中分享 API Key、私密字幕或个人笔记。

## 给编程 Agent 的检查命令

本项目是纯 HTML、CSS 和 JavaScript，没有构建步骤，不需要安装任何依赖，也没有 `package.json`。修改项目后，让你的编程 Agent 在项目文件夹里运行下面这几项检查。

检查所有脚本的语法：

```bash
for f in *.js; do node --check "$f" || echo "SYNTAX ERROR: $f"; done
```

校验扩展清单：

```bash
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest.json is valid')"
```

提交前扫描源码中是否残留凭据：

```bash
grep -rnE "(sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._-]{20,})" --include="*.js" --include="*.json" --include="*.html" . && echo "POSSIBLE SECRET FOUND" || echo "no hardcoded credentials found"
```

项目目前没有自动化测试。如果你需要，请让编程 Agent 先补上测试脚手架和 `package.json`。

Agent 还必须在 `chrome://extensions` 点击“重新加载”，并测试多个真实 YouTube 视频。上面的检查只能发现语法、清单和密钥问题，不能证明真实服务请求和 YouTube 交互一定正常。

## 开源许可

MIT，详见 [LICENSE](LICENSE)。
