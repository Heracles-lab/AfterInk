# AfterInk

[简体中文](README.md) · [MIT license](LICENSE)

**Write freely. Correct quietly.**

AfterInk is a Windows editor for Chinese writing. It waits until you have typed a little more, then uses the following text to check earlier words. For example, in “这篇稿子的内热还要调整”, the writer probably meant 内容 (content). In “他是个外冷内热的人”, 内热 is part of an idiom and should stay.

AfterInk checks text inside its own editor. The interface is in Simplified Chinese. Proofreading requires an internet connection and your own DeepSeek API key. API usage may incur charges.

## Download for Windows

[Download AfterInk.exe for Windows x64](https://github.com/Heracles-lab/AfterInk/releases/latest/download/AfterInk.exe) · [Release notes and SHA-256 checksum](https://github.com/Heracles-lab/AfterInk/releases/latest)

Double-click the executable to launch it. The app bundles Node.js and requires the Microsoft Edge WebView2 Runtime. Enter your DeepSeek key in **API 设置**.

## Build and run

Use Windows x64, Node.js 24 x64, Windows PowerShell 5.1, .NET Framework 4.8 and the Microsoft Edge WebView2 Runtime. The first build downloads dependencies, the WebView2 SDK and third-party licenses.

```powershell
git clone https://github.com/Heracles-lab/AfterInk.git
cd AfterInk
npm ci --ignore-scripts
npm run build:exe
.\dist\AfterInk.exe
```

You can then launch `dist\AfterInk.exe` directly. It extracts the bundled Node.js runtime and editor on first launch. The desktop app needs no separate browser window or local HTTP server.

## Try it

1. Open **API 设置** (API settings) and enter your DeepSeek key. The model ID is `deepseek-flash`.
2. Turn on **自动纠错** (automatic correction) and click **插入例句** (insert sample). Automatic checks start after about 0.8 seconds of inactivity. Typing or composing a character pauses automatic checks and edits. The default protected distance is 30 characters before the caret.
3. Click an entry in **修改记录** (edits) to locate or undo the change. **检查日志** (check history) shows the original text, the proposal, the applied text and reasons for blocked edits.
4. Click **检查并纠正** (check and correct) to process the entire draft in chunks, including the end. **Copy your draft somewhere safe before closing the window.**

## Review blocked suggestions

Open **检查日志** and choose **只看待审批** to review pending suggestions. You can add a note before deciding.

- **通过并应用** applies a suggestion to the current draft even if it exceeded automatic limits. Locate or undo it in the edit history.
- **拒绝** keeps the original. Older suggestions and those whose context changed can receive feedback only. **认可建议** records approval without editing the draft.
- Decisions, notes, review times and subsequent undos are stored with the logs. They are available in JSON exports and the SQLite `check_feedback` view for later analysis. Feedback does not automatically train the model or change global rules.

## How much text is checked?

| Pass | Editable text | Maximum initial read-only context |
| --- | --- | --- |
| Automatic | About 30 characters, staying 30, 50 or 100 characters behind the caret | 60 before and 40, 50 or 100 after |
| Review | Up to 90 characters every 3 chunks or 60 every 2 chunks, optional | 120 on either side |
| Manual | Entire draft in chunks of about 120 characters | 60 before and 40 after |

- Automatic checks prefer sentence endings, clause boundaries and word breaks. A segment may extend to a sentence ending around character 40 if the protected distance permits it. The editor tries to preserve identifiers and dictionary terms. Word segmentation can still make mistakes.
- **Fast mode** makes one model request per segment. **Hybrid mode** keeps the first pass fast and uses Pi Agent for reviews, follow-ups and manual checks. Pi can request more context or defer a decision. It has up to three rounds per segment and no shell or filesystem tools.
- The default limit is two insertions and deletions combined per segment. Choose 0–3, with 0 allowing only equal-length replacements. Each inserted or deleted punctuation mark counts toward the limit. Corrections do not request continuations. Local checks limit rewrites and reject stale results, but mistakes are still possible.
- The personal dictionary accepts up to 50 protected terms or equal-length replacements such as `会议记路=会议记录`, one per line. A built-in rule also handles “回复尝试 → 恢复尝试” in specific contexts. See [engine.mjs](engine.mjs).

## Data and privacy

- DeepSeek receives the target and surrounding text. A short draft may fit into one request. Pi can request up to 600 characters on each side, relevant dictionary entries and the last 12 valid edits or undos. Tool results are sent in the next model request.
- Drafts, undo history and the API key live in memory for the session. The key expires after about an hour of inactivity. Saved dictionary entries stay on this device.
- **Check history persists unencrypted** and may contain text fragments, context, tool results and model suggestions. For compatibility with earlier builds, the database lives at `%LOCALAPPDATA%\Jiaozi\data\history.sqlite`. The API key setting is excluded. History shows 50 entries per page and can filter blocked and pending proposals. Export and clear apply to all entries. Review exports before sharing.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Exercise window selection, validation, offsets, undo and Pi calls with fixed examples |
| `npm run test:exe` | After building, launch the EXE with an isolated profile and test corrections, reviews and persistence across restarts |
| `npm start` | Start the legacy preview at `http://127.0.0.1:18732/` with the last 50 checks in memory |

Automated tests use simulated model responses and require no API key. The in-app **A/B 验证** comparison uses ten fixed examples and makes 20–40 live, potentially billable requests. This small sample is useful for regression checks only.

## License

AfterInk is distributed under the [MIT license](LICENSE). Bundled dependencies retain their own licenses.
