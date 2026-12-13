// ツールパネルの画面で 1 件を開く頼みの形（頼む所・届ける所・受ける画面が読む）。上の機能は declare module で種類を足す
import type { FileTarget } from "@/foundation/ui/navigation/router";

/** 履歴で選ぶよう頼まれたコミット（hash は番号の全体。path はそのコミットで変わったファイルで、なければ null。worktree は作業場所のワークツリーで、本体なら省く） */
export interface CommitTarget {
  hash: string;
  path: string | null;
  worktree?: string;
}

/**
 * ツールパネルの画面で開くよう頼めるもの（種類 → 中身）。上の機能は declare module で種類を足し、その画面が ctx.request で受ける。
 * note の projectId はノートのプロジェクト（共通のノートは、ツールパネルのプロジェクトと違う見えないプロジェクトのもの）。area は notes の置き場の名前
 * （projects は notes を読まないので文字で持ち、notes が読み直す）。newNote はノートの画面で新しいノートを作る頼み（どの欄に作るかはノートの画面が決める）。
 * 作業場所にあるものは、その作業場所を worktree に持つ（本体なら省く。ファイル・コミットは中身の worktree）
 */
export interface ToolViewOpenRequestMap {
  file: { file: FileTarget };
  note: { projectId: number; area: string; path: string; line?: number };
  newNote: Record<never, never>;
  commit: { commit: CommitTarget };
  /** 「ゴミ箱」の画面でその行までスクロールして光らせる（id はゴミ箱の ID。戻すのは利用者） */
  trashItem: { id: string };
  /** 作業場所に付く画面を、その作業場所に切り替えて開くだけ（AI のツールが画面だけを開くとき。worktree はワークツリーで、本体なら省く。中身は受けず、ツールパネルが片付ける） */
  workplace: { worktree?: string };
}

export type ToolViewOpenRequest = { [K in keyof ToolViewOpenRequestMap]: { kind: K } & ToolViewOpenRequestMap[K] }[keyof ToolViewOpenRequestMap];

/** 「履歴」でコミットを選ぶ頼み（⌘K の行と AI の open_commit で同じ。worktree は作業場所のワークツリーで、本体なら null） */
export const commitRequest = (hash: string, path: string | null, worktree: string | null): ToolViewOpenRequest => ({ kind: "commit", commit: { hash, path, ...(worktree ? { worktree } : {}) } });

/** 「ゴミ箱」でその行を光らせる頼み（⌘K の行と AI の open_tool_view で同じ） */
export const trashItemRequest = (id: string): ToolViewOpenRequest => ({ kind: "trashItem", id });

/** 頼みのものがある作業場所（本体・作業場所を持たないものは undefined） */
export function requestWorktree(request: ToolViewOpenRequest): string | undefined {
  if (request.kind === "file") return request.file.worktree;
  if (request.kind === "commit") return request.commit.worktree;
  return "worktree" in request && typeof request.worktree === "string" ? request.worktree : undefined;
}
