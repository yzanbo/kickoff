// ツールパネルの画面で 1 件を開く頼みの形（頼む所・届ける所・受ける画面が読む）。上の機能は declare module で種類を足す

/**
 * ツールパネルの画面で開くよう頼めるもの（種類 → 中身）。上の機能は declare module で種類を足し、その画面が ctx.request を種類で絞って受ける。
 * file の path は作業場所の中のパス（line はその行へ移る）。commit の hash は番号の全体、path はそのコミットで変わったファイルで、なければ null。
 * note の projectId はノートのプロジェクト（共通のノートは、ツールパネルのプロジェクトと違う見えないプロジェクトのもの）。area は notes の置き場の名前
 * （projects は notes を読まないので文字で持ち、notes が読み直す）。newNote はノートの画面で新しいノートを作る頼み（どの欄に作るかはノートの画面が決める）
 */
export interface ToolViewOpenRequestMap {
  file: { path: string; line?: number };
  /** 「変更」の画面でそのファイルの変更を選ぶ（path は作業場所の中のパス） */
  change: { path: string };
  note: { projectId: number; area: string; path: string; line?: number };
  newNote: Record<never, never>;
  commit: { hash: string; path: string | null };
  /** 「ゴミ箱」の画面でその行までスクロールして光らせる（id はゴミ箱の ID。戻すのは利用者） */
  trashItem: { id: string };
  /** 作業場所に付く画面を、その作業場所に切り替えて開くだけ（AI のツールが画面だけを開くとき。中身は受けず、ツールパネルが片付ける） */
  workplace: Record<never, never>;
}

/**
 * 頼み 1 件。作業場所にあるものは、どの種類もその作業場所のワークツリーを worktree に持つ（本体なら省く。作業場所に付く画面は、そこへ切り替えてから受ける）
 */
export type ToolViewOpenRequest = { [K in keyof ToolViewOpenRequestMap]: { kind: K; worktree?: string } & ToolViewOpenRequestMap[K] }[keyof ToolViewOpenRequestMap];

/** 「ファイル」でファイルを開く頼み（⌘K の行と open({ kind: "file" }) で同じ。worktree はファイルのある作業場所のワークツリーで、本体なら null） */
export const fileRequest = (path: string, worktree: string | null, line?: number): ToolViewOpenRequest => ({ kind: "file", path, ...(line ? { line } : {}), ...(worktree ? { worktree } : {}) });

/**
 * 「変更」をその作業場所で開く頼み（path があればそのファイルを選び、なければ作業場所だけ切り替える）。
 * worktree がない（本体）ときも { kind: "workplace" } を返し、ツールパネルが別のワークツリーを表示中なら本体へ戻す
 */
export const changesRequest = (path: string | null | undefined, worktree: string | null | undefined): ToolViewOpenRequest =>
  path ? { kind: "change", path, ...(worktree ? { worktree } : {}) } : { kind: "workplace", ...(worktree ? { worktree } : {}) };

/** 「履歴」でコミットを選ぶ頼み（⌘K の行と AI の open_commit で同じ。worktree は作業場所のワークツリーで、本体なら null） */
export const commitRequest = (hash: string, path: string | null, worktree: string | null): ToolViewOpenRequest => ({ kind: "commit", hash, path, ...(worktree ? { worktree } : {}) });

/** 「ゴミ箱」でその行を光らせる頼み（⌘K の行と AI の open_tool_view で同じ） */
export const trashItemRequest = (id: string): ToolViewOpenRequest => ({ kind: "trashItem", id });
