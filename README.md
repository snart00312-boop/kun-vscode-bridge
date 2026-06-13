# Kun VS Code Bridge

Lightweight VS Code sidebar for the local Kun runtime used by DeepSeek GUI.

Default runtime URL: http://127.0.0.1:8899

## What It Does

- Lists Kun threads that DeepSeek GUI has already saved.
- Opens a thread and renders its historical turn items.
- Subscribes to Kun SSE events for live replies, errors, approvals, and collapsed work process steps.
- Refreshes the thread list while the DEEPSEEK view is visible, so new DeepSeek GUI conversations appear without restarting VS Code.
- Reconnects the selected thread event stream when Kun closes the SSE connection, resuming from the latest seen sequence.
- Keeps the previous task list visible during silent refresh failures instead of clearing it on transient disconnects.
- Provides a Diagnostics view for runtime reachability, SSE state, workspace/plan scanning, classified errors, and recent extension events.
- Shows the selected thread Goal with Kun's trusted status, token usage, budget, and elapsed time when available.
- Scans `.kunsdd/plan/*.md` and legacy `.deepseekgui/plan/*.md` in the selected thread workspace and opens plan chips directly in VS Code.
- Sends new messages to the selected Kun thread.
- Creates a new Kun thread bound to the current VS Code workspace.
- Renders assistant Markdown with headings, lists, inline code, code blocks, and copy buttons.
- Lets you add images/text files, include IDE context, toggle Plan mode, and set a persistent Goal for the thread.
- Lets you allow or deny pending Kun approval items.

## Composer Controls

- `+ Add photos and files`: images are uploaded to Kun attachments when supported; text/code files are added to the next prompt as context; other files are referenced by path.
- `IDE`: off by default. When enabled, the next message includes the active file path, language, cursor position, and selected text.
- `Plan`: sends the next turn with Kun `mode: plan`.
- `Goal`: opens an input box to set or clear the thread goal. The goal is persistent and is not overwritten by normal messages.
- Plan chips: appear after Kun writes GUI plan files for the selected workspace. Click a chip to open the Markdown plan in VS Code.

## Diagnostics

Use the `i` button in the DEEPSEEK header to open Diagnostics. It shows the current Kun base URL, runtime connection status, SSE stream state, active workspace, plan count, pending file count, and recent categorized events. Runtime tokens and authorization-like fields are redacted from diagnostic event details.

## Run In Development

1. Open this folder in VS Code.
2. Keep DeepSeek GUI running so Kun is listening on port 8899.
3. Press F5 and open the Kun icon in the Extension Development Host window.

## Package And Install

Run `npm run package`, then install the generated `kun-vscode-bridge-*.vsix` with `code --install-extension`.

After installing a VSIX, run `Developer: Reload Window` in VS Code.

## Settings

- kunBridge.baseUrl: Kun runtime URL.
- kunBridge.runtimeToken: Bearer token if Kun is not running in insecure local mode.
- kunBridge.model: Model used for new turns, default deepseek-v4-pro.
- kunBridge.reasoningEffort: Reasoning effort for turns, default max.
- kunBridge.workspacePath: Workspace path for new Kun threads. Empty uses the first VS Code folder.
- kunBridge.includeArchived: Show archived Kun threads.

## Note

This extension is only a VS Code UI shell. Model requests, tool execution, file permissions, Skills, MCP, and persistence still belong to Kun/DeepSeek GUI. If DeepSeek GUI shows Kun turn failed because of API key, model access, base URL, or quota issues, this extension will receive the same failure event.

## Known Limitations

- Thread list sync uses an 8 second visible-view poll because Kun currently exposes per-thread SSE rather than a global thread-list event stream.
- Images may degrade to text fallback depending on the active DeepSeek model capabilities.
- If Kun is completely stopped, the panel shows offline and keeps the last task list until Kun returns or the user refreshes.
