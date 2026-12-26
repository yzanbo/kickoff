// 画面の保存のうち、前のパスが入るもの（引っ越しが済んだら表ごと消すので、持ち主の機能ではなくここに並べる。名前が本当にあるかは src/app/renderer/folderMoveStorage.test.ts が見る）

/**
 * 値の直し方:
 * - path: 値がノートのパス（または、その列）そのもの
 * - text: 値の中のどの文字も、文として直す（パス・タブのキー・書きかけの文・添付のノートのどれにも当たる）
 * - prompt: text と、ファイルの名前だけの文字（AI への頼み方の文）
 * - picks: ⌘K で選んだ行の鍵（JSON の文字）の中を、text で直す
 * - hash: 開いたときのノートの指紋だけを直す（利用者が書いているファイルの中身なので、文は変えない）
 * - none: 値は変えない（キーだけを直す）
 */
export type StorageEdit = "path" | "text" | "prompt" | "picks" | "hash" | "none";

export interface StorageRule {
  group: string;
  name: string;
  edit: StorageEdit;
  /** ID ごとの保存の、ID の頭にある番号（省いたもの = 番号がないか、中身にプロジェクトの番号が入っている） */
  id?: "project" | "chat";
  /** ID が「プロジェクト:ノートのパス」か（ID も付け替える） */
  keyPath?: boolean;
}

const rules = (group: string, list: Record<string, Omit<StorageRule, "group" | "name">>): StorageRule[] => Object.entries(list).map(([name, rule]) => ({ group, name, ...rule }));

export const STORAGE_RULES: readonly StorageRule[] = [
  ...rules("notes", {
    selected: { edit: "path", id: "project" },
    openFolders: { edit: "path", id: "project" },
    draft: { edit: "hash", id: "project", keyPath: true },
    chatStartDraft: { edit: "text", id: "project", keyPath: true },
    chatStartAttachments: { edit: "text", id: "project", keyPath: true },
    planInstruction: { edit: "text", id: "project" },
  }),
  ...rules("composer", { draft: { edit: "text", id: "chat" }, attachments: { edit: "text", id: "chat" }, newChatDrafts: { edit: "text" } }),
  ...rules("conversation", {
    newChildDraft: { edit: "text", id: "chat" },
    newChildAttachments: { edit: "text", id: "chat" },
    bubbleEdit: { edit: "text", id: "chat" },
    approvalDraft: { edit: "text", id: "chat" },
  }),
  ...rules("compact", {
    promptDraft: { edit: "text", id: "project" },
    heldEdit: { edit: "text", id: "chat" },
    heldEditText: { edit: "text", id: "chat" },
    heldEditAttachments: { edit: "text", id: "chat" },
  }),
  ...rules("queue", { queuedEdits: { edit: "text", id: "chat" } }),
  ...rules("palette", { opened: { edit: "text" }, picks: { edit: "picks" } }),
  ...rules("tasks", { promptDraft: { edit: "prompt", id: "project" }, addDraft: { edit: "text", id: "project" }, relatedWindowTab: { edit: "text" } }),
  ...rules("panel", { popoutWindowTabs: { edit: "text" } }),
  ...rules("snippets", { formDraft: { edit: "text" } }),
  ...rules("subagents", { tellDraft: { edit: "text", id: "chat" }, tellAttachments: { edit: "text", id: "chat" } }),
  // ノートのフォルダが作業場所の中にあるときだけ、キーのパスに当たる
  ...rules("files", { draft: { edit: "none", id: "project", keyPath: true } }),
];
