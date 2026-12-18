# AfterInk

[简体中文](README.md) · [MIT license](LICENSE)

**Write freely. Correct quietly.**

AfterInk is a Windows editor for Chinese writing. It waits until you have typed a little more, then uses the following text to check earlier words. For example, in “这篇稿子的内热还要调整”, the writer probably meant 内容 (content). In “他是个外冷内热的人”, 内热 is part of an idiom and should stay.

AfterInk checks text inside its own editor. The interface is in Simplified Chinese. Proofreading requires an internet connection and your own DeepSeek API key. API usage may incur charges.

## Download for Windows

[Download AfterInk.exe for Windows x64](https://github.com/Heracles-lab/AfterInk/releases/latest/download/AfterInk.exe) · [Release notes and SHA-256 checksum](https://github.com/Heracles-lab/AfterInk/releases/latest)

**v0.2.1 is the writing edition.** Open the downloaded app to edit Markdown, manage files and export Word documents offline. To enable automatic proofreading, click the gear in the lower right and enter your own DeepSeek API key.

For full-document checks, manual approval or check history, download [v0.1.0](https://github.com/Heracles-lab/AfterInk/releases/tag/v0.1.0) or build the lab edition from source. Both editions bundle Node.js and require the Microsoft Edge WebView2 Runtime.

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

## Writing edition

The single-column editor uses [Milkdown Crepe](https://github.com/Milkdown/milkdown) 7.25.0. Select text for formatting controls.

1. Ctrl+Shift+O chooses a folder. The [VSCode Elements tree](https://vscode-elements.github.io/components/tree/) loads subfolders on demand and shows UTF-8 .md, .markdown and .mdown files. The last folder and expanded directories are remembered locally. Ctrl+Shift+L toggles the sidebar, Ctrl+P searches document names in the folder and its subfolders, and Ctrl+Shift+E reveals the current document.
   - Right-click a row or blank area for file actions. With tree focus, Insert creates a document, Ctrl+Shift+N creates a folder, F2 renames, and Ctrl+X then Ctrl+V moves an item to another folder. Name conflicts cancel the operation.
   - Delete requests a move to the Recycle Bin. Folder operations affect all contents, including files hidden from the tree. Check any recycling warnings from Windows.
   - Changes to file names and folders refresh the tree automatically. Manual refresh remains available when monitoring is unavailable. External edits never replace the open text automatically.
2. The word count and settings gear float in the lower right. Click the gear or press Ctrl+, for file actions, appearance and automatic proofreading. Use **保存设置** to save without enabling checks. Select **在此设备上记住密钥** to save the key with Windows DPAPI for the current user in `%LOCALAPPDATA%\AfterInk\Writer\data\deepseek.dpapi`. After a restart, click **开启纠错** to reuse it. Disabling checks keeps the saved key. **删除已存密钥** removes it. Otherwise keys last only for the current session.
3. Set the target segment size and the protected distance before the caret independently from 1 to 160 characters. Both default to 30. After about 0.8 seconds of inactivity, the checker finds nearby word and clause boundaries. The protected tail may remain unchecked. Every three segments it reviews up to three times the target size, capped at 160 characters. Each segment allows up to two insertions and deletions combined.
4. Hover over a green correction or deletion marker to see the original text. Ctrl+click restores that edit. Ctrl+Z undoes the last action.
5. Ctrl+N creates a draft, Ctrl+O opens a document, Ctrl+S saves the current file and Ctrl+Shift+S saves a copy. Highlights stay out of the file. Switching prompts for unsaved changes and starts a separate undo history.
6. DeepSeek receives text segments with context, potentially a whole short draft. Code blocks, inline code and links are excluded. Changes across formatting boundaries are skipped. The writing edition keeps no check log and uses a separate profile for its theme.

### Export to Word

Click the floating export icon in the lower left or press Ctrl+Shift+W and select a .docx destination. Export includes unsaved edits and applied corrections, omits proofreading highlights and leaves the Markdown file and its save status unchanged. Right-click another Markdown document in the tree to export the version on disk without switching documents.

The bundled [markdown-docx](https://github.com/vace/markdown-docx) converter runs offline without Office, Pandoc or an API key. It embeds PNG, JPEG, GIF and BMP images. Relative paths resolve within the saved document's folder and its subfolders. Remote images and paths outside that folder are skipped. Unavailable images retain a text reference and trigger a notice. Image limits are 16 MB each and 64 MB combined.

## Lab edition

Run  `npm run build:lab` to create `dist\lab\AfterInk.exe`. The settings, approval tools and history below apply to the lab edition only.

### Try it

1. Type, paste, or click **插入例句** (insert sample) in the empty editor. The moon or sun button switches between light and dark themes.
2. Turn on **自动纠错** (automatic correction) in the status bar and enter your DeepSeek key when prompted. The model ID is `deepseek-flash`. Open **设置** (settings) to change the key, dictionary, or proofreading preferences.
3. Checks start after about 0.8 seconds of inactivity and leave the last 30 characters before the caret alone by default. Typing or composing a character pauses automatic checks and edits. Click a highlight or **修改记录** (edits) to locate or undo changes and access **检查日志** (check history). Press Esc to close the sidebar.
4. Click **检查并纠正** (check and correct) to process the entire draft in chunks, including the end. **Closing the window clears your draft. Use 复制全文 (copy all) and save the text in a file first.**

### Review blocked suggestions

Open **检查日志** and choose **只看待审批** to review pending suggestions. You can add a note before deciding.

- **通过并应用** applies a suggestion to the current draft even if it exceeded automatic limits. Locate or undo it in the edit history.
- **拒绝** keeps the original. Older suggestions and those whose context changed can receive feedback only. **认可建议** records approval without editing the draft.
- Decisions, notes, review times and subsequent undos are stored with the logs. They are available in JSON exports and the SQLite `check_feedback` view for later analysis. Feedback does not automatically train the model or change global rules.

### How much text is checked?

| Pass | Editable text | Maximum initial read-only context |
| --- | --- | --- |
| Automatic | About 30 characters, staying 30, 50 or 100 characters behind the caret | 60 before and 40, 50 or 100 after |
| Review | Up to 90 characters every 3 chunks or 60 every 2 chunks, optional | 120 on either side |
| Manual | Entire draft in chunks of about 120 characters | 60 before and 40 after |

- Automatic checks prefer sentence endings, clause boundaries and word breaks. A segment may extend to a sentence ending around character 40 if the protected distance permits it. The editor tries to preserve identifiers and dictionary terms. Word segmentation can still make mistakes.
- **Fast mode** makes one model request per segment. **Hybrid mode** keeps the first pass fast and uses Pi Agent for reviews, follow-ups and manual checks. Pi can request more context or defer a decision. It has up to three rounds per segment and no shell or filesystem tools.
- The default limit is two insertions and deletions combined per segment. Choose 0–3, with 0 allowing only equal-length replacements. Each inserted or deleted punctuation mark counts toward the limit. Corrections do not request continuations. Local checks limit rewrites and reject stale results, but mistakes are still possible.
- The personal dictionary accepts up to 50 protected terms or equal-length replacements such as `会议记路=会议记录`, one per line. A built-in rule also handles “回复尝试 → 恢复尝试” in specific contexts. See [engine.mjs](engine.mjs).

### Data and privacy

- DeepSeek receives the target and surrounding text. A short draft may fit into one request. Pi can request up to 600 characters on each side, relevant dictionary entries and the last 12 valid edits or undos. Tool results are sent in the next model request.
- Drafts, undo history and the API key live in memory for the session. The key expires after about an hour of inactivity. Your theme preference and saved dictionary entries stay on this device.
- **Check history persists unencrypted** and may contain text fragments, context, tool results and model suggestions. For compatibility with earlier builds, the database lives at `%LOCALAPPDATA%\Jiaozi\data\history.sqlite`. The API key setting is excluded. History shows 50 entries per page and can filter blocked and pending proposals. Export and clear apply to all entries. Review exports before sharing.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Exercise window selection, validation, offsets, undo and Pi calls with fixed examples |
| `npm run test:exe` | Test composition handling, corrections, highlights, undo and Markdown serialization in the writing edition |
| `npm run test:lab` | Test approval, history and persistence in the lab edition |
| `npm start` | Start the legacy preview at `http://127.0.0.1:18732/` with the last 50 checks in memory |

Automated tests use simulated model responses and require no API key. The lab edition’s **A/B 验证** comparison uses ten fixed examples and makes 20–40 live, potentially billable requests. This small sample is useful for regression checks only.

## License

AfterInk is distributed under the [MIT license](LICENSE). Bundled dependencies retain their own licenses. After launching the writing edition, look in `%LOCALAPPDATA%\AfterInk\Writer\app-<build hash>\licenses\`. The [Milkdown Crepe copyright and MIT license](https://github.com/Milkdown/milkdown/blob/v7.25.0/LICENSE) appear in `Editor.txt`. The math font license appears in `KaTeX-fonts.txt`.
