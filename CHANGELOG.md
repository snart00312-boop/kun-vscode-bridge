# Changelog

## 0.2.0 (unreleased)

- **Diagnostics**: Added a sidebar Diagnostics view for runtime reachability, SSE state, workspace/plan scanning, recent events, and classified errors.
- **Diagnostics**: Redacts token-like diagnostic details before sending them to the webview.
- **Engineering**: Split monolithic extension.js into lib/ modules: config, utils, kun-client, workspace-service.
- **Engineering**: Split media/main.js into media/js/ modules: utils, markdown, render, events, main.
- **Engineering**: Added test suite with 69 unit tests covering Markdown rendering, plan path validation, workspace selection, SSE event reduction, and diagnostics.
- **Engineering**: Updated package.json with repository metadata and expanded check/test scripts.

## 0.1.3

- Added DEEPSEEK Goal support with persistent objective, status, token usage display.
- Added Plan chip display for .kunsdd/plan/*.md files with direct open in VS Code.
- Added composer controls: IDE context toggle, Plan mode, image/file attachment.
- Added thread-level approval allow/deny cards.
- Improved SSE reconnection with exponential backoff (1.5s).
- Added `kunBridge.includeArchived` setting.

## 0.1.2

- Added SSE-based live event streaming for turn items.
- Added Markdown rendering (headings, lists, inline formatting, code blocks with copy).
- Added connection state badge (offline / connecting / connected / reconnecting).
- Added "View All" thread list expansion.
- Added silent background refresh to preserve last-known task list during transient failures.

## 0.1.1

- Added thread creation bound to VS Code workspace.
- Added IDE context (active file, cursor, selection) sent with prompts.
- Added runtime info display.

## 0.1.0

- Initial release.
- Right sidebar webview connecting to local Kun runtime (http://127.0.0.1:8899).
- Thread list with select and message send.
- Basic plain-text message rendering.
- Settings: baseUrl, runtimeToken, model, reasoningEffort, workspacePath.
