import { isUsableWorktree, type GitWorktree } from "@shared/foundation/workplace";
import { worktreeBaseLabel, type NewWorktree, type WorktreeBase } from "@shared/foundation/worktreeBase";
import { baseName } from "@/foundation/ui/lib/format";

/** どこで作業するか（プロジェクトと、ワークツリーのフォルダ。null = 本体）。画面の中の形で、API には query の worktree で渡す */
export interface WorkplaceRef {
  projectId: number;
  worktree: string | null;
}

/** 作業場所の見分けの文字（"<projectId>:<worktree>"。本体は空。読み直す effect の依存・覚えた結果の見分けに使う） */
export const workplaceKey = (ref: WorkplaceRef): string => `${ref.projectId}:${ref.worktree ?? ""}`;

export const sameWorkplace = (a: WorkplaceRef, b: WorkplaceRef): boolean => a.projectId === b.projectId && a.worktree === b.worktree;

/** 作業場所を選ぶ部品の答え（本体・いまあるワークツリー・新しく作るワークツリー） */
export type WorkplaceChoice = { kind: "main" } | { kind: "existing"; path: string } | ({ kind: "new" } & NewWorktree);

/** 新しく作るワークツリーの元の説明（決めていなければ null） */
export function newWorktreeBaseNote(base: WorktreeBase | null): string | null {
  if (base === null) return null;
  return base.kind === "checkout" ? "もうあるブランチを取り出します" : `元のブランチ: ${worktreeBaseLabel(base)}`;
}

/** 選んだ作業場所のフォルダ（チャットの worktree_path と同じ形。null = 本体、undefined = 新しく作るワークツリーで、まだない） */
export const workplacePath = (place: WorkplaceChoice): string | null | undefined => (place.kind === "existing" ? place.path : place.kind === "main" ? null : undefined);

/**
 * 見ている作業場所（worktree。null = 本体）が、もうないワークツリーか（一覧 list を読み込み終わっていて、使えるワークツリーに見つからない）。
 * フォルダが消えて Git に記録だけ残るもの（prunable）・作業するフォルダがないもの（folder_missing）も、コアが 404 で断るので、ないものに数える。読み込む前（undefined）は決めない
 */
export const isGoneWorktree = (list: readonly GitWorktree[] | undefined, worktree: string | null): boolean =>
  Boolean(list && worktree && !list.some((w) => w.path === worktree && !w.main && isUsableWorktree(w)));

/** 手元の一覧にないワークツリーを、取り直した一覧（reload）で確かめた答え。unknown = 取り直せなかった（ないとは言えない。作ったばかりのものかもしれない） */
export type WorktreeCheck = "listed" | "gone" | "unknown";

export const checkWorktree = (reload: () => Promise<readonly GitWorktree[]>, worktree: string): Promise<WorktreeCheck> =>
  reload().then(
    (list) => (isGoneWorktree(list, worktree) ? "gone" : "listed"),
    () => "unknown",
  );

/**
 * 一覧にないワークツリーのフォルダの名前。プロジェクトのフォルダがリポジトリの中のフォルダなら、worktree はその中の位置なので、本体と同じ分を除いて
 * ワークツリーのフォルダの名前にする（除かないと、どれも「web」のように中のフォルダの名前になる）
 */
export function unlistedWorktreeName(list: readonly GitWorktree[] | undefined, worktree: string): string {
  const main = list?.find((w) => w.main);
  const inner = main && main.path !== main.root ? main.path.slice(main.root.length) : "";
  return baseName(inner && worktree.endsWith(inner) ? worktree.slice(0, -inner.length) : worktree);
}

/**
 * 作業場所を選ぶ欄の選択肢（path が null なら本体）。選べるのは本体と、使えるワークツリーだけ（消えた・プロジェクトのフォルダがないものはコアが断る）。
 * 見ているワークツリー（value）がその中にない間（作ったばかりで取り直す前・取り直せなかった）も、フォルダの名前で足す（ないままだと、ブラウザは先頭の「本体」を選んだように見せる）
 */
export function pickerOptionsOf(list: readonly GitWorktree[], value: string | null): { path: string | null; name: string }[] {
  const options = list.filter((w) => w.main || isUsableWorktree(w)).map((w) => ({ path: w.main ? null : w.path, name: w.branch ?? baseName(w.root) }));
  return value === null || options.some((o) => o.path === value) ? options : [...options, { path: value, name: unlistedWorktreeName(list, value) }];
}

/** もうないワークツリー（isGoneWorktree）から本体に戻したときの知らせの文（一覧に残っていれば、その理由とブランチ名で、なければフォルダ名で出す） */
export function goneWorktreeNotice(list: readonly GitWorktree[] | undefined, worktree: string): string {
  const wt = list?.find((w) => w.path === worktree);
  const name = wt?.branch ?? (wt ? baseName(wt.root) : unlistedWorktreeName(list, worktree));
  if (wt?.folder_missing) return `ワークツリー（${name}）にプロジェクトのフォルダがないので、本体に戻しました`;
  return `ワークツリー（${name}）が見つからないので、本体に戻しました`;
}

/** ワークツリーのブランチ名（ブランチから外れていれば "HEAD a1b2c3d"） */
export const branchName = (w: GitWorktree) => w.branch ?? `HEAD ${w.head.slice(0, 7)}`;

/**
 * チャットの作業場所の種類。main: 本体 / worktree: ワークツリー /
 * missing: ワークツリーのフォルダが見つからない（アプリの外で消された）。
 * ワークツリーを片付けて本体に戻ったチャットは本体（片付けたブランチは乗せたときの説明にだけ出す）
 */
export type WorkplaceKind = "main" | "worktree" | "missing";

/** 見出しなどの補足に出す、作業場所の種類の名前 */
export const WORKPLACE_KIND_LABELS: Record<WorkplaceKind, string> = {
  main: "本体",
  worktree: "ワークツリー",
  missing: "フォルダなし",
};

/**
 * ブランチの印の先頭に出す、作業場所の短い名前（印は作業場所が主で、ブランチ名はその後ろの補足）。
 * フォルダなしは消えたワークツリーなので WT（点線の枠で見分け、理由は説明に出す）
 */
export const WORKPLACE_SHORT_LABELS: Record<WorkplaceKind, string> = {
  main: "本体",
  worktree: "WT",
  missing: "WT",
};

/** 作業場所を決めるのに使うチャットの項目（片付けた印は、まだ送っていない新しいチャットなどにはないので省ける） */
export interface WorkplaceChat {
  worktree_path: string | null;
  branch: string | null;
  finished_worktree_branch?: string | null;
}

export interface ChatWorkplace {
  /** まとめるときのキー（同じ作業場所なら同じ） */
  key: string;
  kind: WorkplaceKind;
  /** ブランチ名（分からなければフォルダ名。Git でない本体は空） */
  name: string;
  /** マウスを乗せたときの説明 */
  title: string;
}

/**
 * チャットの作業場所とブランチ（ブランチの印・作業場所でまとめたときの見出し・ボードのレーンで共通）。
 * 色と種類は作業場所で決め、ブランチ名はいまのブランチを出す（本体のチャットは、chats.branch が違っても本体のいまのブランチ）。
 * 一覧にないとき（読み込む前・アプリの外で消された）は、チャットが最後に作業したブランチ（chats.branch）を仮に出す。
 * outdated = 一覧を取り直せず、前に届いたもののまま（useOutdatedWorktrees）。そこにないだけでは、消えたとは言わない（作ったばかりのワークツリーかもしれない）。
 * ワークツリーを片付けて本体に戻ったチャット（finished_worktree_branch。次に送るまで）は、片付けたブランチを説明に添える
 */
export function workplaceOf(chat: WorkplaceChat, list: GitWorktree[] | undefined, outdated = false): ChatWorkplace {
  const path = chat.worktree_path;
  if (path) {
    const wt = list?.find((w) => w.path === path);
    if (wt && isUsableWorktree(wt)) return { key: path, kind: "worktree", name: branchName(wt), title: `ブランチ: ${branchName(wt)}\n作業場所: ワークツリー（${path}）` };
    // 一覧を読み込み終わって見つからない・フォルダが消えている・ブランチにプロジェクトのフォルダがない
    if (wt || (list && !outdated)) {
      const name = wt?.branch ?? (chat.branch || baseName(wt?.root ?? path));
      const why = wt?.folder_missing ? "に、プロジェクトのフォルダがありません。そのブランチにフォルダがない可能性があります" : "のフォルダが見つかりません。アプリの外で消された可能性があります";
      return { key: path, kind: "missing", name, title: `ブランチ: ${name}\n作業場所: ワークツリー（${path}）${why}` };
    }
    const name = chat.branch || baseName(path);
    const unsure = list ? "\nワークツリーの一覧を取り直せないので、フォルダがあるかは確かめられていません" : "";
    return { key: path, kind: "worktree", name, title: `ブランチ: ${name}\n作業場所: ワークツリー（${path}）${unsure}` };
  }
  const main = list?.find((w) => w.main);
  const mainBranch = main ? branchName(main) : null;
  // 片付けたチャットの chats.branch は片付けたワークツリーのブランチなので、一覧を読む前の仮の名前にも使わない
  const name = mainBranch ?? (chat.finished_worktree_branch ? "" : (chat.branch ?? ""));
  const history = chat.finished_worktree_branch ? `\n以前の作業場所: ワークツリー（ブランチ ${chat.finished_worktree_branch}。片付けて本体に戻しました）` : "";
  return { key: "", kind: "main", name, title: `ブランチ: ${name || "不明"}\n作業場所: 本体${history}` };
}

/** 作業場所でまとめるときの並び: 本体 → ワークツリー（名前順）→ フォルダなし */
const KIND_ORDER: Record<WorkplaceKind, number> = { main: 0, worktree: 1, missing: 2 };
export const compareWorkplaces = (a: ChatWorkplace, b: ChatWorkplace) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name);

/**
 * 同じ作業場所（worktreePath。null = 本体）で作業中のチャットの数（except のチャットは数えない）。
 * 同じフォルダで同時に作業すると、ファイルがぶつかることがあるので知らせるのに使う（チャットの画面・新しいチャットで共通）
 */
export function countBusyAt(chats: readonly { id: number; worktree_path: string | null; status: string }[], worktreePath: string | null, except?: number): number {
  let count = 0;
  for (const chat of chats) if (chat.id !== except && chat.worktree_path === worktreePath && chat.status === "running") count++;
  return count;
}
