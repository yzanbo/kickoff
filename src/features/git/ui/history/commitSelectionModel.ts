// 履歴のコミットの表で、いくつかのコミットを選ぶ計算（⌘クリック・Shift クリック）と、選んだコミットにまとめて効く操作の材料（当てる順・確かめの文・パッチをつなげる）
import type { GitCommit } from "@shared/git/types";
import { shortHash } from "./commitMenuModel";

/** 表で選んでいるコミット */
export interface CommitSelection {
  /** 選んだコミット（選んだ順。最後が新しく足したもの） */
  hashes: string[];
  /** Shift クリックの起点（最後にふつうのクリック・⌘クリックをした行） */
  anchor: string;
  /** 下の詳細に出すコミット（最後にクリックした行。⌘クリックで外したら、残りの最後） */
  primary: string;
}

/** クリックのときに押していたキー（⌘ は足す・外す、Shift は起点から間をまとめて足す） */
export interface ClickKeys {
  meta: boolean;
  shift: boolean;
}

/** 1 つだけ選ぶ（ふつうのクリック・左の一覧・親を押したとき・選んでいない行の右クリック） */
export const singleSelection = (hash: string): CommitSelection => ({ hashes: [hash], anchor: hash, primary: hash });

/**
 * 表の行をクリックしたあとの選び（order は表の並び。何も選ばなくなったら null）。
 * Shift は起点から押した行までを、いまの選びに足す（起点が表にない・選んでいないときはふつうのクリック）。⌘ は押した行を足す・外す
 */
export function clickSelection(sel: CommitSelection | null, hash: string, order: readonly string[], keys: ClickKeys): CommitSelection | null {
  if (!sel) return singleSelection(hash);
  if (keys.shift) {
    const from = order.indexOf(sel.anchor);
    const to = order.indexOf(hash);
    if (from < 0 || to < 0) return singleSelection(hash);
    // 起点から押した行へ向かう順に足す（押した行が最後 = 主のコミット）
    const range = from <= to ? order.slice(from, to + 1) : order.slice(to, from + 1).reverse();
    const kept = sel.hashes.filter((h) => !range.includes(h));
    return { hashes: [...kept, ...range], anchor: sel.anchor, primary: hash };
  }
  if (keys.meta) {
    if (!sel.hashes.includes(hash)) return { hashes: [...sel.hashes, hash], anchor: hash, primary: hash };
    const rest = sel.hashes.filter((h) => h !== hash);
    if (rest.length === 0) return null;
    return { hashes: rest, anchor: hash, primary: sel.primary === hash ? rest[rest.length - 1] : sel.primary };
  }
  return singleSelection(hash);
}

/** 右クリックした行が、いくつか選んだうちの 1 つか（そうなら選んだすべてのメニュー、違えばその 1 行のメニュー） */
export const isMultiTarget = (sel: CommitSelection | null, hash: string): boolean => sel !== null && sel.hashes.length > 1 && sel.hashes.includes(hash);

/** 選んだコミットを表の並び（新しい順。表は git log --topo-order なので、子が親より上）にする。表にないものは外す */
export function inTableOrder<C extends Pick<GitCommit, "hash">>(hashes: readonly string[], commits: readonly C[]): C[] {
  const chosen = new Set(hashes);
  return commits.filter((c) => chosen.has(c.hash));
}

/** チェリーピックは古い順（親から子へ。表の並びの逆）、リバートは新しい順（子から先に打ち消す）に当てる */
export function applyOrder<C>(kind: "cherry_pick" | "revert", newestFirst: readonly C[]): C[] {
  return kind === "cherry_pick" ? [...newestFirst].reverse() : [...newestFirst];
}

/**
 * 確かめのダイアログに並べるコミット（短い番号と件名を 1 行ずつ。多ければ max 件まで）。並べきれない分は「ほか n 件」で、
 * total は全部の数（コアが数だけ数えて件名は 10 件まで返す、強制プッシュ・リセットで消えるコミットのとき）
 */
export function commitListText(commits: readonly Pick<GitCommit, "hash" | "subject">[], total = commits.length, max = 10): string {
  const shown = commits.slice(0, max).map((c) => `・${shortHash(c.hash)} ${c.subject}`);
  if (total > shown.length) shown.push(`ほか ${total - shown.length} 件`);
  return shown.join("\n");
}

/** いくつかのパッチを 1 つにつなげる（間を空行で区切り、git am がメールごとに分けられる形に）。全体が max 文字を超えたら null */
export function joinPatches(patches: readonly string[], max: number): string | null {
  const joined = patches.map((p) => p.replace(/\n*$/, "\n")).join("\n");
  return joined.length > max ? null : joined;
}
