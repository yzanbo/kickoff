// タスク詳細の「GitHub」欄の計算（純粋な関数。テストは taskGitHubModel.test.ts）: 1 件の開き方・行の中身（題名・状態・マージを止めているもの・ブランチ・取れないときの言葉）・
// 見出しの右の言葉・聞き直す間隔
import { normalizeGitHubHost } from "@shared/foundation/codeHost";
import { githubItemStateOf, githubPrBranches, type GitHubStateTone } from "@shared/github/itemState";
import { MERGE_PROBLEMS, mergeProblemsOf, type MergeProblem } from "@shared/github/mergeProblems";
import type { GitHubItemSummary } from "@shared/github/types";
import { TASK_GITHUB_STALE, TASK_GITHUB_UNAVAILABLE, type TaskGitHubLink, type TaskGitHubLinkState, type TaskGitHubStates } from "@shared/tasks/githubLinks";
import { formatDayTime } from "@/foundation/ui/lib/time";

export type GitHubLinkOpenMode = "kickoff" | "url";

/** 状態がまだ届いていない行の言葉 */
export const TASK_GITHUB_CHECKING = "GitHub に確かめています…";

/** CI の途中・衝突の計算の途中の PR を聞き直す間隔 */
export const TASK_GITHUB_RECHECK_MS = 60_000;

/** プロジェクトの連携先（linked）と同じホスト・リポジトリか（違うものだけ、行にリポジトリ名を出す） */
export function isLinkedRepo(link: Pick<TaskGitHubLink, "host" | "repo">, linked: TaskGitHubStates["linked"] | undefined): boolean {
  return !!linked && normalizeGitHubHost(linked.host) === normalizeGitHubHost(link.host) && linked.repo.toLowerCase() === link.repo.toLowerCase();
}

/**
 * 紐づけた PR・Issue の開き方を決める。プロジェクトの連携先（linked）と同じホスト・リポジトリで、いま GitHub に聞けたものだけ Kickoff の GitHub で開き、
 * 別リポジトリ・聞けない・ない・まだ届いていないときは保存 URL を利用者の設定した開き方で開く
 */
export function githubLinkOpenMode(link: Pick<TaskGitHubLink, "host" | "repo">, linked: TaskGitHubStates["linked"] | undefined, state: TaskGitHubLinkState | undefined): GitHubLinkOpenMode {
  if (!state?.item || state.problem !== null) return "url";
  return isLinkedRepo(link, linked) ? "kickoff" : "url";
}

/** 開いている PR（下書きも）のマージを止めているもの（ほかは空） */
function openPrProblems(item: GitHubItemSummary): MergeProblem[] {
  if (item.kind !== "pr" || item.state !== "open") return [];
  return mergeProblemsOf({
    draft: item.is_draft,
    conflict: item.merge_conflict === true,
    ciFailed: item.checks === "failure" || item.checks === "cancelled",
    ciPending: item.checks === "pending",
    reviewDecision: item.review_decision,
  });
}

/** 見出しに短く出し、行で赤くするもの（直さないとマージできないもの。下書き・途中・承認待ちは、待てば済むか自分で決めたことなので入れない） */
const BLOCKING_LABELS: Partial<Record<MergeProblem, string>> = { conflict: "衝突あり", ci_failed: "CI 失敗", changes_requested: "変更の依頼" };

/** 行に出す、マージの前に見るもの 1 つ（problem なら赤） */
export interface GitHubLinkCheck {
  text: string;
  problem: boolean;
}

/** 開いている PR の CI・衝突・承認。使っていない項目（CI がない・レビューの決まりも承認もない）と、GitHub がまだ計算していない衝突は出さない */
function openPrChecks(item: GitHubItemSummary): GitHubLinkCheck[] {
  if (item.kind !== "pr" || item.state !== "open") return [];
  const problems = new Set(openPrProblems(item));
  const out: GitHubLinkCheck[] = [];
  const add = (text: string, problem = false) => out.push({ text, problem });
  if (problems.has("ci_failed")) add("CI 失敗", true);
  else if (problems.has("ci_pending")) add("CI 実行中");
  else if (item.checks !== null) add("CI 成功");
  if (item.merge_conflict !== null) add(problems.has("conflict") ? "衝突あり" : "衝突なし", problems.has("conflict"));
  if (problems.has("changes_requested")) add("変更の依頼", true);
  else if (problems.has("review_required")) add("承認待ち");
  if (item.approvals) add(`承認 ${item.approvals}`);
  return out;
}

/** 1 件の行の中身 */
export interface GitHubLinkRowView {
  /** 要約（1 行目の題名と状態の印。取れていなければ null で、1 行目に種類・リポジトリ・番号を出す） */
  item: GitHubItemSummary | null;
  /** 2 行目の状態の名前（GitHub の画面と同じ「マージ済み」など。取れていなければ null） */
  stateLabel: string | null;
  /** 状態の色の種類（data-pr-state。取れていなければ null） */
  tone: GitHubStateTone | null;
  /** 開いている PR の CI・衝突・承認（ほかは空） */
  checks: GitHubLinkCheck[];
  /** マージ済みの PR の、いつ・どこへ（ほかは null） */
  merged: string | null;
  /** PR のブランチの元とマージ先（Issue・取れていない・GitHub が答えなかったときは null） */
  branches: { head: string; base: string } | null;
  /** 添える言葉（取れない・最後に確認した状態・確かめている。なければ null）と、その理由（data-tip。なければ null） */
  note: string | null;
  noteTip: string | null;
}

/** 1 件の行（state = その紐づけの状態。まだ届いていなければ undefined で、checking なら確かめている。failure = 状態を読めなかった理由） */
export function githubLinkRowView(state: TaskGitHubLinkState | undefined, checking: boolean, failure: string | null, now = new Date()): GitHubLinkRowView {
  const item = state?.item ?? null;
  if (!item) {
    const note = !state && checking ? TASK_GITHUB_CHECKING : TASK_GITHUB_UNAVAILABLE;
    return { item: null, stateLabel: null, tone: null, checks: [], merged: null, branches: null, note, noteTip: state?.problem ?? (note === TASK_GITHUB_UNAVAILABLE ? failure : null) };
  }
  const note = state?.problem ? TASK_GITHUB_STALE : null;
  const { label, tone } = githubItemStateOf(item);
  const merged = item.merged_at === null ? null : `${formatDayTime(item.merged_at, now)}${item.base_ref ? ` に ${item.base_ref} へ` : ""}`;
  return { item, stateLabel: label, tone, checks: openPrChecks(item), merged, branches: githubPrBranches(item), note, noteTip: state?.problem ?? null };
}

/** 見出しの右の言葉 1 つ（tone = 状態の色の種類。blocking なら赤、どちらでもなければ薄い字） */
export interface GitHubHeadMark {
  text: string;
  tone: GitHubStateTone | null;
  blocking: boolean;
}

/** 見出しで状態を並べる順（まだ動いているものを先に） */
const HEAD_TONES: readonly GitHubStateTone[] = ["open", "draft", "merged", "done", "closed", "skipped"];

/**
 * 見出しの右の言葉（畳んでいても状態が分かるように）。1 件なら「#107 開いている」、いくつもあれば状態ごとの数。マージを止めているものは後ろに短く。
 * いま GitHub に聞けたものだけを数え、聞けなかったものは「不明」の数にする。1 件も聞けていなければ空（件数だけ）
 */
export function githubHeadMarks(states: readonly TaskGitHubLinkState[]): GitHubHeadMark[] {
  const items = states.flatMap((s) => (s.item && s.problem === null ? [s.item] : []));
  const [first] = items;
  if (!first) return [];
  const looks = items.map(githubItemStateOf);
  const marks: GitHubHeadMark[] = [];
  if (states.length === 1) {
    const { label, tone } = githubItemStateOf(first);
    marks.push({ text: `#${first.number} ${label}`, tone, blocking: false });
  } else {
    for (const tone of HEAD_TONES) {
      for (const label of new Set(looks.filter((l) => l.tone === tone).map((l) => l.label))) {
        marks.push({ text: `${label} ${looks.filter((l) => l.label === label).length}`, tone, blocking: false });
      }
    }
    if (items.length < states.length) marks.push({ text: `不明 ${states.length - items.length}`, tone: null, blocking: false });
  }
  const problems = new Set(items.flatMap(openPrProblems));
  const blocking = MERGE_PROBLEMS.filter((p) => problems.has(p)).flatMap((p) => BLOCKING_LABELS[p] ?? []);
  return [...marks, ...blocking.map((text) => ({ text, tone: null, blocking: true }))];
}

/** 聞き直す間隔（CI が途中か、GitHub が衝突をまだ計算している開いた PR がある間だけ。ほかは undefined で、聞き直さない） */
export function githubRecheckInterval(states: readonly TaskGitHubLinkState[] | undefined): number | undefined {
  const moving = states?.some(({ item }) => item?.kind === "pr" && item.state === "open" && (item.checks === "pending" || item.merge_conflict === null));
  return moving ? TASK_GITHUB_RECHECK_MS : undefined;
}
