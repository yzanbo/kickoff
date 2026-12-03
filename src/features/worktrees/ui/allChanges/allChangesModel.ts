// 全変更の画面の計算（作業場所に残っているもの・数のバッジ・欄の並びと畳み方・開いているものの読み書き・つながるチャット。純粋）
import type { ProjectChanges, WorkplaceChanges } from "@shared/worktrees/types";

/** 欄の開閉を覚える場所（ツールパネルの変更・ほかの「全」の画面とは別に覚える） */
export const ALL_CHANGES_FOLD_PLACE = "allChanges";

/** 行に出す数の種類（出す順） */
export const CHANGE_COUNT_KINDS = ["changes", "unpushed", "only_here"] as const;
export type ChangeCountKind = (typeof CHANGE_COUNT_KINDS)[number];

/**
 * 数のバッジの名前（バッジは「名前 数」。短いので説明は CHANGE_COUNT_TIPS）。only_here は数えるもの（このブランチにしかないコミット）でなく、
 * 消したときに起きること（ワークツリーを消すときの確かめ WorktreeRemovalInfo と同じ数）で呼ぶ
 */
export const CHANGE_COUNT_LABELS: Record<ChangeCountKind, string> = { changes: "変更", unpushed: "未プッシュ", only_here: "消すと失う" };

export const CHANGE_COUNT_TIPS: Record<ChangeCountKind, string> = {
  changes: "コミットしていない変更のあるファイル",
  unpushed: "どのリモートにもないコミット",
  only_here: "ワークツリーをブランチごと消すと失うコミット（このブランチにしかなく、ほかのブランチにもリモートにもない）",
};

/**
 * 行に出す数（出さないものは 0）。プッシュしていないコミットはリモートがあるときだけ（WorktreeRemovalInfo と同じく、リモートがなければプッシュの話はしない）。
 * このブランチにしかないコミットはワークツリーだけ（ブランチごと消すと失うものを知らせる数で、本体は消せない。リモートのないリポジトリでは本体のブランチのコミットがほぼ全部入る）
 */
export function shownCounts(w: WorkplaceChanges): Record<ChangeCountKind, number> {
  return { changes: w.changes, unpushed: w.has_remote ? w.unpushed : 0, only_here: w.worktree === null ? 0 : w.only_here };
}

/** 数のバッジ（0 のものは出さない） */
export function countParts(counts: Record<ChangeCountKind, number>): { kind: ChangeCountKind; text: string }[] {
  return CHANGE_COUNT_KINDS.flatMap((kind) => (counts[kind] > 0 ? [{ kind, text: `${CHANGE_COUNT_LABELS[kind]} ${counts[kind]}` }] : []));
}

/** 作業場所に何か残っているか（出す数のどれかがある・フォルダのなくなったワークツリー = 片付け残り） */
export function hasLeftovers(w: WorkplaceChanges): boolean {
  const counts = shownCounts(w);
  return w.missing || CHANGE_COUNT_KINDS.some((kind) => counts[kind] > 0);
}

/** 欄の中の行: 何か残っている作業場所（そのまま並べる）と、何もない作業場所（「何もない作業場所 N 件」に畳む）。どちらも本体が先の並びのまま */
export function splitWorkplaces(workplaces: readonly WorkplaceChanges[]): { left: WorkplaceChanges[]; clean: WorkplaceChanges[] } {
  return { left: workplaces.filter(hasLeftovers), clean: workplaces.filter((w) => !hasLeftovers(w)) };
}

/** プロジェクトの数の合計（欄の見出しに出す） */
export function projectTotals(p: ProjectChanges): Record<ChangeCountKind, number> {
  const total: Record<ChangeCountKind, number> = { changes: 0, unpushed: 0, only_here: 0 };
  for (const w of p.workplaces) {
    const counts = shownCounts(w);
    for (const kind of CHANGE_COUNT_KINDS) total[kind] += counts[kind];
  }
  return total;
}

/**
 * 欄の様子: loading = まだ数えていない・error = 数えられなかった・left = どこかに残っている・
 * clean = どの作業場所にも何もない・plain = Git で管理していない
 */
export type SectionState = "loading" | "error" | "left" | "clean" | "plain";

export interface AllChangesSection {
  projectId: number;
  title: string;
  state: SectionState;
}

export function sectionState(p: ProjectChanges | undefined): SectionState {
  if (!p) return "loading";
  if (p.error !== null) return "error";
  if (!p.repo) return "plain";
  return p.workplaces.some(hasLeftovers) ? "left" : "clean";
}

/** 見るものがない欄か（何もない・Git でない。欄は初めは閉じ、並びでは下の「何もないプロジェクト」にまとめる） */
export const isQuietSection = (s: Pick<AllChangesSection, "state">): boolean => s.state === "clean" || s.state === "plain";

/**
 * 欄の並び: 上に「見るもの」（残っている・数えている途中・数えられなかった）、下に「何もないプロジェクト」（何もない・Git でない。まとめて畳む）。
 * どちらもプロジェクトを渡した順（サイドバーと同じ並び。共通・アーカイブしたものは置く側が外して渡す）
 */
export function arrangeSections(projects: readonly { id: number; name: string }[], counts: ReadonlyMap<number, ProjectChanges>): { shown: AllChangesSection[]; quiet: AllChangesSection[] } {
  const sections = projects.map((p) => ({ projectId: p.id, title: p.name, state: sectionState(counts.get(p.id)) }));
  return { shown: sections.filter((s) => !isQuietSection(s)), quiet: sections.filter(isQuietSection) };
}

/** 何か残っている作業場所の数（左の上に出す。数え終えたプロジェクトだけ） */
export const leftPlaceCount = (counts: Iterable<ProjectChanges>): number => [...counts].reduce((n, p) => n + p.workplaces.filter(hasLeftovers).length, 0);

/** 開いている作業場所（worktree が null なら本体） */
export interface AllChangesSelection {
  projectId: number;
  worktree: string | null;
}

/** 開いているものを保存の形（「プロジェクト:ワークツリーのフォルダ」。本体はフォルダを空に）にする */
export const allChangesSelectedText = (s: AllChangesSelection): string => `${s.projectId}:${s.worktree ?? ""}`;

/** 保存した開いているものを読む（読めなければ null） */
export function parseAllChangesSelected(text: string): AllChangesSelection | null {
  const m = /^(\d+):(.*)$/s.exec(text);
  return m ? { projectId: Number(m[1]), worktree: m[2] || null } : null;
}

export const isSelectedWorkplace = (s: AllChangesSelection | null, projectId: number, worktree: string | null): boolean => !!s && s.projectId === projectId && s.worktree === worktree;

/**
 * 開いているものを、いまの数と照らす: そのプロジェクトを数え終えていて、その作業場所がもうない（片付けた・Kickoff の外で消した）・
 * Git でなくなったなら null。数え終える前は、そのまま（読み込み中に選びを消さない）
 */
export function liveSelection(s: AllChangesSelection | null, counts: ReadonlyMap<number, ProjectChanges>): AllChangesSelection | null {
  if (!s) return null;
  const p = counts.get(s.projectId);
  if (!p || p.error !== null) return s;
  return p.workplaces.some((w) => w.worktree === s.worktree) ? s : null;
}

/** その作業場所で動くチャット（worktree_path が同じもの。並びは渡した順 = 最後に動いた順） */
export const chatsAt = <C extends { worktree_path: string | null }>(chats: readonly C[], worktree: string | null): C[] => chats.filter((c) => c.worktree_path === worktree);
