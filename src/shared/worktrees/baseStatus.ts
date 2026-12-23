// ワークツリーの元のブランチの、いまの様子（コアが一覧に付け、画面がチップの説明に出す）
import type { GitWorktree } from "@shared/foundation/workplace";

/** 元のブランチの様子: open = まだマージされていない・merged = マージ済み・gone = もうない（マージされたかは分からない） */
export type WorktreeBaseState = "open" | "merged" | "gone";

/** マージ先の様子: ready = 数を比べられる・behind = マージのコミットがまだ手元にない（最新を取ってきていない）・missing = マージ先のブランチが手元に 1 つもない・removed = リモートのマージ先が消え、手元には古いものだけがある（取ってくる相手がない） */
export type MergedIntoState = "ready" | "behind" | "missing" | "removed";

export interface WorktreeBaseStatus {
  /** 元のブランチの名前（「feat/a」「origin/main」） */
  name: string;
  state: WorktreeBaseState;
  /** マージ先のブランチの名前（merged のときだけ。ほかは null） */
  into: string | null;
  /** マージ先の様子（merged のときだけ。ほかは null） */
  into_state: MergedIntoState | null;
  /** 元のブランチ（マージ済みならマージ先）にあって、このワークツリーのブランチにないコミットの数（数える相手がない・調べられなければ null） */
  pending: number | null;
}

declare module "@shared/foundation/workplace" {
  interface GitWorktree {
    /** 元のブランチの様子（一覧の API だけが付ける。Kickoff で新しく作ったブランチだけで、記録がない・調べられなければ付かない） */
    base?: WorktreeBaseStatus;
  }
}

/** 数の文（0 件なら言うことがないので null） */
const pendingText = (pending: number | null): string | null =>
  pending === null ? "取り込んでいないコミットの数は、調べられませんでした" : pending === 0 ? null : `まだ取り込んでいないコミットが ${pending} 件`;

function detailOf({ state, into, into_state, pending }: WorktreeBaseStatus): string | null {
  if (state === "gone") return "もうありません";
  if (state === "open") return pendingText(pending);
  const merged = `${into} にマージ済み`;
  if (into_state === "missing") return `${merged}。${into} は手元にありません`;
  if (into_state === "removed") return `${merged}。${into} は、リモートにもうありません`;
  // 0 件と同じ見え方にすると、取り込むものがないように見える
  if (into_state === "behind") return `${merged}。${into} の最新を、まだ取ってきていません`;
  const count = pendingText(pending);
  if (count === null) return merged;
  return pending === null ? `${merged}。${count}` : `${merged}。${into} に、${count}`;
}

/** チップの説明に添える行（様子が付いていなければ空） */
export function worktreeBaseLines(worktree: Pick<GitWorktree, "base"> | undefined): string[] {
  const base = worktree?.base;
  if (!base) return [];
  const detail = detailOf(base);
  return [`元のブランチ: ${base.name}${detail === null ? "" : `（${detail}）`}`];
}
