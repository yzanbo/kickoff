// 新しいワークツリーのブランチの元。画面・下書き・API・AI の予約のどこでも、この形のまま渡す

/** 元: branch = 手元かリモートのブランチ（いつも refs/… の完全な名前。同じ名前のタグと取り違えない）/ commit = 作業場所がブランチから外れているときの、見えていたコミット */
export type WorktreeStart = { kind: "branch"; ref: string } | { kind: "commit"; sha: string };

/** 頼む形: 元から新しく作るか、もうあるブランチをそのまま取り出す（checkout。元は使わない） */
export type WorktreeBase = WorktreeStart | { kind: "checkout" };

/** 新しく作るワークツリー（base が null なら、はじめの元に任せる = 前の形の下書き・元を選べないとき） */
export interface NewWorktree {
  branch: string;
  base: WorktreeBase | null;
}

/** 受け取った・残しておいた値を元の形にする（合わなければ null）。ブランチは完全な名前だけを受ける（短い名前では、同じ名前のタグと取り違える） */
export function parseWorktreeBase(value: unknown): WorktreeBase | null {
  const { kind, ref, sha } = (value ?? {}) as Partial<Record<"kind" | "ref" | "sha", unknown>>;
  if (kind === "checkout") return { kind };
  if (kind === "branch" && typeof ref === "string" && ref.length <= 400 && /^refs[/](heads|remotes)[/]./.test(ref)) return { kind, ref };
  if (kind === "commit" && typeof sha === "string" && /^[0-9a-f]{40,64}$/.test(sha)) return { kind, sha };
  return null;
}

/** 元のブランチの、画面と文に出す名前（「main」「origin/main」） */
export function baseRefName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

/** 元の呼び名（ブランチの名前。ブランチから外れていれば、短くした番号） */
export function worktreeBaseLabel(base: WorktreeStart): string {
  return base.kind === "branch" ? baseRefName(base.ref) : `いまのコミット（${base.sha.slice(0, 9)}）`;
}

/**
 * 元に選べるもの: refs = 手元とリモートのブランチ（どれも完全な名前。最後のコミットが新しい順）、initial = その作業場所のはじめの元（まだコミットがなければ null）、
 * in_use = 本体など、決まった置き場所でない作業場所が使っていて、取り出せない手元のブランチ（refs と同じ綴り。決まった置き場所のものは、そのワークツリーを使う）、
 * planned = 作業場所を移す予約が、これから作るブランチの名前（まだ refs にない。同じ名前は予約できないので、はじめの名前はこれも避ける）
 */
export interface WorktreeBaseChoices {
  refs: string[];
  initial: WorktreeStart | null;
  in_use: string[];
  planned: string[];
}

const LOCAL = "refs/heads/";

/** 手元のブランチか（違えばリモートのブランチ） */
export const isLocalRef = (ref: string): boolean => ref.startsWith(LOCAL);

/** 手元のブランチの完全な名前 */
export const localRef = (branch: string): string => `${LOCAL}${branch}`;

/** もう使っている名前（手元のブランチと、予約がこれから作るもの。はじめの名前と AI の案は、これと重ならない名前にする） */
export const takenNames = ({ refs, planned }: Pick<WorktreeBaseChoices, "refs" | "planned">): string[] => [...refs.filter(isLocalRef).map(baseRefName), ...planned];

/** ブランチの名前（完全な名前でも）を比べるときの形。大文字・小文字だけ違う名前は、Mac では同じブランチになる（git switch Main と打つと、作業場所の答えも「Main」になる） */
export const branchKey = (name: string): string => name.toLowerCase();

export const sameBranch = (a: string, b: string): boolean => branchKey(a) === branchKey(b);

/** まだ使っていない名前（使っていれば -2・-3…を付ける。大文字・小文字だけ違う名前も、使っているものとみなす） */
export function unusedBranch(base: string, usedBranches: readonly (string | null)[]): string {
  const used = new Set(usedBranches.map((name) => (name === null ? null : branchKey(name))));
  const isUsed = (name: string) => used.has(branchKey(name));
  if (!isUsed(base)) return base;
  let n = 2;
  while (isUsed(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * branch と、大文字・小文字だけ違う名前のブランチ（なければ null）。macOS のファイルは大文字・小文字を区別しないので、作ると同じブランチを 2 か所で取り出すことになる。
 * 「/」の前だけが違うときも同じ（「Feat/b」は「feat/a」と同じフォルダに入る）
 */
export function caseTwinOf(branch: string, branches: readonly string[]): string | null {
  const within = (name: string, prefix: string) => name === prefix || name.startsWith(`${prefix}/`);
  const parts = branch.split("/");
  for (let depth = 1; depth <= parts.length; depth++) {
    const prefix = parts.slice(0, depth).join("/");
    if (branches.some((name) => within(name, prefix))) continue;
    return branches.find((name) => within(branchKey(name), branchKey(prefix))) ?? null;
  }
  return null;
}
