// ショートカットの一覧のまとまり（13）と、まとまりの中の並び（キーの登録の一覧の項目の id）。
// まとまりはよく使う順、まとまりの中は関係のある操作を隣に（次 / 前・開く / 閉じる）。変えられないキーは画面がまとまりの下に寄せる。
// キーの登録の一覧の項目は、どれもちょうど 1 か所に入れる（@/app/renderer/registry.test.ts が確かめる。キーを宣言したら、ここにも足す）

export const SHORTCUT_CATEGORIES = ["find", "chat", "composer", "conversation", "sidebar", "panel", "notes", "files", "database", "terminal", "common", "app", "click"] as const;
export type ShortcutCategory = (typeof SHORTCUT_CATEGORIES)[number];

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  find: "探す・移動",
  chat: "チャット",
  composer: "チャット欄",
  conversation: "会話",
  sidebar: "プロジェクト・サイドバー",
  panel: "パネル・タブ・ウィンドウ",
  notes: "ノート",
  files: "ファイル・変更・GitHub",
  database: "DB",
  terminal: "ターミナル・ブラウザ・画像",
  common: "どこでも使う部品",
  app: "アプリのメニューと Mac",
  click: "クリックと一緒",
};

const dirs = (prefix: string, names: readonly string[]): string[] => names.map((name) => `${prefix}.${name}`);

export const SHORTCUT_LAYOUT: Record<ShortcutCategory, readonly string[]> = {
  find: [
    "palette.open",
    "page.find",
    "files.codeSearch",
    "palette.contentSearch",
    "palette.clearRecents",
    "chatList.activeChats",
    "navigation.back",
    "navigation.forward",
    ...dirs("allViews", ["projects", "notes", "github", "docker", "changes", "db"]),
    "projects.switchBoardChats",
    "settings.open",
    "settings.shortcuts",
    "paletteFilter.next",
    "paletteFilter.previous",
    "palette.openInWindow",
  ],
  chat: [
    "chat.new",
    "chat.newChild",
    "sidebar.openNextChat",
    "sidebar.openPreviousChat",
    "chat.readToggle",
    "chat.rename",
    "chat.archive",
    "conversation.toggleHeaderRow",
    "childChats.openCardInWindow",
    "childChats.toggleTabList",
    "tasks.start",
  ],
  composer: [
    "composer.focus",
    ...dirs("composer", ["send", "sendNow", "sendLater", "recallOlder", "recallNewer", "stop", "cyclePermission"]),
    "ai.openOptionMenu",
    "composer.acceptSuggestion",
    "composer.closeSuggestions",
    "voice.toggleDictation",
    "voice.cancel",
    "snippets.save",
    "snippets.cancel",
    "composer.saveEdit",
    "composer.cancelEdit",
    "queue.saveEditAndSendNow",
    "queue.clearSelection",
    "composer.newline",
  ],
  conversation: [
    ...dirs("conversation", ["find", "findClear", "openPromptHistory", "jumpToPrompt", "previousPrompt", "nextPrompt", "scrollToBottom", "pickChoice", "answerOther", "deny", "denyBack"]),
    "subagents.closeTell",
  ],
  sidebar: [
    ...dirs("sidebar", ["toggle", "nextProject", "prevProject", "nextProjectArrow", "prevProjectArrow", "nextProjectVertical", "prevProjectVertical", "projectN"]),
    ...dirs("sidebar", ["nextChat", "previousChat", "selectNextChat", "selectPreviousChat"]),
    "chatList.clearSelection",
    ...dirs("projects", ["pickFirst", "addTag", "openTagSuggestions", "closeTagSuggestions"]),
  ],
  panel: [
    "projects.toggleToolPanel",
    "chatPanel.toggleSide",
    "projects.toolViewN",
    ...dirs("toolViews", ["files", "search", "ai-config", "changes", "history", "notes", "tasks", "db", "docker", "github", "ci", "trash", "browser"]),
    ...dirs("panel", ["closeTab", "nextTab", "previousTab", "reopenClosedTab", "popOutTab"]),
    "view.refresh",
    "panel.splitRight",
    "panel.close",
    "chatPanel.findInSide",
  ],
  notes: [
    "notes.newNote",
    "notes.toggleHiddenFiles",
    "notes.titleSave",
    ...dirs("notes", ["intoTableBelow", "intoTableAbove", "tableNextCell", "tablePreviousCell", "tableCellBelow", "tableLineBreak", "tableLeave"]),
    ...dirs("notes", ["tableEdgePrevious", "tableEdgeNext", "tableEdgeUp", "tableEdgeDown"]),
    ...dirs("notes", ["sheetUp", "sheetDown", "sheetLeft", "sheetRight", "sheetEdit", "sheetClear", "sheetCommitDown", "sheetCommitRight", "sheetCommitLeft", "sheetCancelEdit"]),
    "notes.clearSelection",
    "notes.planCreate",
    "meetingRecording.start",
    "meetingRecording.stop",
  ],
  files: [
    ...dirs("files", ["find", "findReplace", "toggleWrap", "clearSelection", "searchRerun", "searchOlder", "searchNewer", "searchReplaceAll"]),
    "git.commit",
    "git.clearSelection",
    ...dirs("github", ["submit", "applySearch", "openPrNotice"]),
  ],
  database: [
    ...dirs("database", ["find", "run", "runAll", "applyFilter", "copyCell", "editCell", "cellUp", "cellDown", "cellLeft", "cellRight"]),
    ...dirs("database", ["commitCellEdit", "cancelCellEdit", "cellNewline"]),
  ],
  terminal: ["terminal.toggleBottom", "terminal.new", "ports.open", ...dirs("browser", ["newTab", "focusAddress", "back", "forward", "hardReload"]), ...dirs("image", ["previous", "next", "zoomIn", "zoomOut", "fit"])],
  common: [
    "document.save",
    "document.saveAll",
    ...dirs("editor", ["outdent", "indent", "addCursorAbove", "addCursorBelow", "toggleComment", "find"]),
    ...dirs("menu", ["next", "previous", "openSubmenu", "closeSubmenu", "close"]),
    "popover.close",
    ...dirs("dialog", ["confirm", "suggest", "close"]),
    ...dirs("picker", ["next", "previous", "pick"]),
    ...dirs("tree", ["next", "previous", "first", "last", "expand", "collapse"]),
    "item.rename",
    "item.open",
    ...dirs("field", ["commit", "commitMultiline", "cancel", "clearSearch"]),
    ...dirs("find", ["next", "previous", "close", "replace", "replaceAll", "caseSensitive", "wholeWord", "regex"]),
    "tabs.next",
    "tabs.previous",
    "verticalTabs.next",
    "verticalTabs.previous",
  ],
  app: [
    ...dirs("app", ["hide", "hideOthers", "quit", "closeWindow", "minimize", "fullScreen", "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "emoji"]),
    ...dirs("app", ["devTools", "actualSize", "zoomIn", "zoomOut"]),
    ...dirs("mac", ["spotlight", "finderSearch", "inputSource", "switchApp", "switchWindow", "screenshot", "missionControl", "switchSpace", "dock", "helpSearch"]),
    ...dirs("mac", ["keyboardFocus", "voiceOver", "accessibility", "forceQuit", "lockScreen", "logOut"]),
  ],
  click: [
    "select.toggleByClick",
    "select.rangeByClick",
    "snippets.sendByClick",
    "chat.openFileByClick",
    "childChats.openCardInWindowByClick",
    "projects.openViewInWindowByClick",
    "files.openInNewTabByClick",
    "database.addSortByClick",
    "notes.openLinkByClick",
    "notes.importCopyByDrag",
    "link.swapTargetByClick",
    "terminal.openUrlByClick",
    "image.zoomByWheel",
  ],
};

/** その項目の入るまとまりの名前（どこにもなければ null） */
export function categoryLabelOf(id: string): string | null {
  const category = SHORTCUT_CATEGORIES.find((c) => SHORTCUT_LAYOUT[c].includes(id));
  return category === undefined ? null : SHORTCUT_CATEGORY_LABELS[category];
}
