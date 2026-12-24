// AI に渡すタスクの文（指示に添えるタスクの文脈・確かめの結果と、AI のツールの結果）。純粋な関数で、場所の引き当てと
// AI に見せないノートの場所を除くのは呼ぶ側（aiView.ts）。どの AI にも同じ文を渡すので、ツールの名前は kickoff_chat の短い名前で書く
import { TASK_STATE_LABELS, taskNumberLabel, taskTitle, type TaskLink } from "@shared/chat/chatTask";
import { openWaitsOf } from "@shared/chat/chatWaits";
import { standingContextGone, standingContextHead } from "@shared/chat/prompts";
import type { TaskGitHubLink, TaskGitHubLinkState } from "@shared/tasks/githubLinks";
import { stepProgress } from "@shared/tasks/flow";
import { reviewingSideOf, type TaskReview, type TaskReviewFinding, type TaskReviewViewpoint } from "@shared/tasks/reviews";
import { currentStepList, stepListSummary, stepListTitle, stepsOfList, type TaskStepList } from "@shared/tasks/steps";
import { TASK_ROOT } from "@shared/tasks/names";
import { TASK_DIRS_GUIDE } from "@shared/tasks/promptRules";
import { proposalMark } from "@shared/tasks/tools";
import { rowWaitTexts } from "@shared/tasks/waits";
import { CANDIDATE_STATE_LABELS, PROPOSAL_KIND_LABELS, type CandidateItem, type TaskProposal, type TaskStep, type TaskSummary } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { githubLinkLines } from "./aiGitHubText";
import { reviewLines } from "./aiReviewText";
import { nextStepHint, USAGE_LINES } from "./aiStateText";
import { waitLines } from "./aiWaitText";

/** AI に見せるタスクの中身（場所は引き当て済み。AI に見せないノートの場所を指す参考資料は除いてある） */
export interface AiTaskView {
  summary: TaskSummary;
  /** フォルダの絶対パス（見つからなければ null） */
  folder: string | null;
  /** 実装した作業場所（記録のあるタスクだけ。省略時は行を出さない） */
  implWorkplace?: ImplWorkplaceResolution;
  /** ステップのリスト（作った順。文はいまのリストを詳しく・前のリストは数だけにする） */
  stepLists: TaskStepList[];
  /** ステップ（全部のリストの行） */
  steps: TaskStep[];
  /** レビューの記録（両側。省略時は空） */
  reviews?: TaskReview[];
  /** レビューの観点（全部のレビューの。省略時は空。出すのはレビュー中のいまの回の分） */
  viewpoints?: TaskReviewViewpoint[];
  /** レビュー指摘（省略時は空） */
  findings?: TaskReviewFinding[];
  /** 紐づけた GitHub の PR・Issue（省略時は空） */
  githubLinks?: TaskGitHubLink[];
  /** その GitHub の状態（紐づけの ID で引く。聞いていなければ省く） */
  githubStates?: readonly TaskGitHubLinkState[];
  /** 参考資料（where = 種類と場所の文・missing = ノート・ファイルの先が見つからない） */
  refs: { id: number; where: string; memo: string | null; missing: boolean }[];
  /** まだ押されていない確かめ（このタスクの分） */
  pending: TaskProposal[];
}

/** 伝える確かめの結果（recent = 前に送ったときが分からないので、最近のものを並べた） */
export interface AiProposalResults {
  list: TaskProposal[];
  recent: boolean;
}

/**
 * 前に伝えたものが分からないとき（read_task・指示に添える確かめの結果で、コアを起動し直した・初めて送る・つながるタスクが変わった）に伝える、
 * 最近の確かめの結果の数
 */
export const RECENT_RESULTS = 3;

/** タスクの文脈の頭（家系などのほかの文脈と続けて渡るので、どこからが何かを書く。中身が同じ回は添えないので、その断りも） */
const CONTEXT_HEAD = standingContextHead("タスク");

/** 確かめの結果の知らせの頭（タスクの文脈と別に、伝えていない結果があるときだけ添える） */
const RESULTS_HEAD = "Kickoff からのタスクの確かめの結果（利用者の発言ではありません）:";

/** 前に添えたタスクの文脈が無くなったとき（タスクから外れた・確かめが片付いた・見せない場所になった）に 1 回だけ添える 1 行 */
export const TASK_CONTEXT_GONE = standingContextGone("タスク", "このチャットは、もうタスクにつながっていません。");

/** ノート・ファイルの参考資料の先がないときに添える文（動かした・名前を変えたなら、AI が探して直せるように理由の例も書く） */
const REF_MISSING = "見つかりません。名前を変えた・動かした・消したなど";

/** 改行を空白にする（一覧の 1 行に収める） */
const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

/** チャットとのつながり方（文脈の初めの文。AI が自分の立場を分かるように、画面の呼び名より詳しく書く） */
const LINK_TEXTS: Record<TaskLink, string> = {
  direct: "チャット（このタスクに直につないだ）",
  inherited: "子チャット（親のチャットのつながりを引き継いだ）",
  file: "チャット（タスクのフォルダの中のファイルのノートのチャット）",
};

/**
 * 一覧の 1 行（「- 0063 名前［実装中・ステップ 3/12・押されていない確かめ 1］」。進みはいまのリストで、レビュー中はその側のいまの回の観点、
 * 仕様レビュー修正中は直す指摘。取消は理由も）
 */
export function taskListLine(t: TaskSummary): string {
  const progress = stepProgress(t.steps_checked, t.steps_total);
  const progressLabel = t.state === "spec_review_fixing" ? "指摘修正" : reviewingSideOf(t.state) !== null ? "観点" : "ステップ";
  const marks = [
    TASK_STATE_LABELS[t.state],
    progress && `${progressLabel} ${progress}`,
    t.open_findings_count > 0 && `未対応指摘 ${t.open_findings_count}`,
    t.pending_proposals > 0 && `押されていない確かめ ${t.pending_proposals}`,
    t.folder_missing && "フォルダが見つからない",
    ...rowWaitTexts(openWaitsOf(t)),
  ].filter(Boolean);
  const reason = t.state === "cancelled" && t.cancel_reason ? ` 取消の理由: ${oneLine(t.cancel_reason)}` : "";
  return `- ${taskTitle(t)}［${marks.join("・")}］${reason}`;
}

/** タスク候補の 1 行（「- 見出し/タイトル.md」。完了・取消・押されていない確かめと、AI が入れた候補は印を添える。画面の行の AI のバッジと同じく、人が入れたものには付けない） */
export function candidateListLine(item: CandidateItem): string {
  const state = item.state === "open" ? "" : `［${CANDIDATE_STATE_LABELS[item.state]}${item.cancel_reason ? ` 理由: ${oneLine(item.cancel_reason)}` : ""}］`;
  return `- ${item.path}${state}${item.pending_proposals > 0 ? `［押されていない確かめ ${item.pending_proposals}］` : ""}${item.added_by === "ai" ? "［AI が入れた］" : ""}`;
}

/** 押された・［しない］で閉じた確かめ（同じ確かめは 1 つにし、押された時刻の新しい順。同じなら ID の大きい順） */
export function answeredProposals<P extends TaskProposal>(list: readonly P[]): P[] {
  return [...new Map(list.map((p) => [p.id, p])).values()]
    .filter((p) => p.status === "accepted" || p.status === "rejected")
    .sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? "") || b.id - a.id);
}

/**
 * 確かめの呼び名（「タスク 0063 の「つなぎ替える」（確かめ ID: 12）」）。project は共通のチャットがほかのプロジェクトに出した確かめのときのプロジェクトの名前で、
 * 番号・タスク候補の前に付ける（「タスク kickoff 0063 の…」「kickoff のタスク候補「a.md」の…」）
 */
export function proposalText(p: TaskProposal, project: string | null = null): string {
  const candidate = `${project === null ? "" : `${project} の`}タスク候補「${p.candidate_path}」の`;
  const target = p.task_number !== null ? `タスク ${taskNumberLabel(p.task_number, project)} の` : p.candidate_path !== null ? candidate : "";
  return `${target}「${PROPOSAL_KIND_LABELS[p.payload.kind]}」${proposalMark(p.id)}`;
}

/** 確かめのプロジェクトの名前（ほかのプロジェクトの確かめだけ。自分のプロジェクトなら null。proposalText の project） */
type ProposalProjectOf = (p: TaskProposal) => string | null;

const ownProject: ProposalProjectOf = () => null;

/** 押した結果の行（押した・［しない］で閉じた） */
const resultLine = (p: TaskProposal, projectOf: ProposalProjectOf): string =>
  `  - ${proposalText(p, projectOf(p))}→ ${p.status === "accepted" ? "利用者が押しました" : "利用者は［しない］で閉じました"}`;

/** まだ押されていない確かめの行（なければ空） */
function pendingLines(pending: readonly TaskProposal[], projectOf: ProposalProjectOf): string[] {
  return pending.length === 0 ? [] : ["- まだ押されていない確かめ（押すのは利用者）:", ...pending.map((p) => `  - ${proposalText(p, projectOf(p))}`)];
}

/** 確かめの結果の行（なければ空） */
function resultLines(results: AiProposalResults, projectOf: ProposalProjectOf): string[] {
  if (results.list.length === 0) return [];
  return [results.recent ? "- 最近の確かめの結果（前に伝えたものを含むことがあります）:" : "- 前に送ったあとの確かめの結果:", ...results.list.map((p) => resultLine(p, projectOf))];
}

/** ステップの行（「  - [x] ID 12: 文（AI がチェック）（完了条件）」） */
function stepLine(step: TaskStep): string {
  const by = step.checked_by === null ? "" : step.checked_by === "ai" ? "（AI がチェック）" : "（人がチェック）";
  return `  - [${step.checked_at === null ? " " : "x"}] ID ${step.id}: ${oneLine(step.text)}${by}${step.is_goal ? "（完了条件）" : ""}`;
}

/** いまのリストの行（なければ、足すと「実装 1」ができること。完了条件の印の付いた行がなければ、付けるよう添える） */
function currentListLines(list: TaskStepList | null, steps: readonly TaskStep[]): string[] {
  if (list === null) return ["- ステップのリスト: まだありません（edit_task の add_step で足すと「実装 1」ができます）"];
  const title = stepListTitle(list);
  if (steps.length === 0) return [`- いまのリスト「${title}」: まだステップがありません`];
  const goal = steps.some((s) => s.is_goal) ? "" : "。完了条件の行がまだありません（add_step の goal: true か set_goal で付ける）";
  return [`- いまのリスト「${title}」（[x] はチェック済み${goal}）:`, ...steps.map(stepLine)];
}

/** ステップの行（いまのリストとそのステップ・前のリストの要約。レビューの観点はレビューの行に出す） */
function stepLines(v: AiTaskView): string[] {
  const current = currentStepList(v.stepLists);
  const lines = currentListLines(current, current === null ? [] : stepsOfList(v.steps, current.id));
  // 前のリストは数だけ（読むのはいまのリスト。前のリストのチェックのないステップも直せる）
  const past = v.stepLists.filter((l) => l.id !== current?.id);
  if (past.length > 0) lines.push(`- 前のリスト: ${past.map((l) => stepListSummary(l, stepsOfList(v.steps, l.id))).join("・")}`);
  return lines;
}

/** 実装した作業場所の行（記録したものだけ。つないだチャットから推した場所は、実装のある所とは限らないので出さない） */
function implWorkplaceLines(impl: ImplWorkplaceResolution | undefined): string[] {
  if (!impl?.recorded) return [];
  const branch = impl.kind === "worktree" && impl.branch !== null ? `（ブランチ ${impl.branch}）` : "";
  const missing = impl.kind === "unavailable" && impl.worktree_path !== null ? `（\`${impl.worktree_path}\`）` : "";
  const where = impl.kind === "main" ? "本体" : impl.kind === "worktree" ? `\`${impl.worktree_path}\`${branch}` : `見つかりません${missing}`;
  return [`- 実装した作業場所: ${where}`];
}

/**
 * タスクの中身の行（文脈と read_task で同じ形。確かめは呼ぶ側が足す）。read_task だけが、GitHub の聞けない理由と済んだ指摘の全文を出す
 * （文脈は済んだ指摘を 1 行にする。aiReviewText.ts。完了待ちの相手も、文脈は粗く出す。aiWaitText.ts）
 */
export function taskBodyLines(v: AiTaskView, use: "context" | "read" = "context"): string[] {
  const t = v.summary;
  const lines = [`- 状態: ${TASK_STATE_LABELS[t.state]}`];
  if (t.cancel_reason) lines.push(`- ${t.state === "cancelled" ? "取消の理由" : "前に取消にしたときの理由"}: ${oneLine(t.cancel_reason)}`);
  lines.push(...waitLines(t, use));
  lines.push(v.folder === null ? "- フォルダ: 見つかりません（名前を変えた・動かした・ゴミ箱に入れたなど。利用者に確かめてください）" : `- フォルダ（資料の置き場。中の資料は要るときに読む。${TASK_DIRS_GUIDE}）: \`${v.folder}\``);
  lines.push(...implWorkplaceLines(v.implWorkplace), ...stepLines(v));
  lines.push(...reviewLines(t, v.reviews ?? [], v.findings ?? [], v.viewpoints ?? [], use === "read" ? "full" : "brief"));
  lines.push(...githubLinkLines(v.githubLinks ?? [], v.githubStates, { reasons: use === "read" }));
  if (v.refs.length > 0) lines.push("- 参考資料:", ...v.refs.map((r) => `  - ID ${r.id} ${r.where}${r.missing ? `（${REF_MISSING}）` : ""}${r.memo ? ` — ${oneLine(r.memo)}` : ""}`));
  return lines;
}

/** list_tasks の結果（タスク・タスク候補・取り込み待ちの数） */
export function taskListText(input: {
  project: string;
  /** タスクの置き場がない（まだタスクがない） */
  empty: boolean;
  query: string | null;
  tasks: readonly TaskSummary[];
  /** 完了・取消で除いたタスクの数（include_closed なら 0） */
  closedHidden: number;
  candidates: readonly CandidateItem[];
  /** タスク候補のフォルダの絶対パス */
  candidateDir: string;
  pendingFolders: number;
}): string {
  if (input.empty) return `プロジェクト「${input.project}」には、まだタスクがありません（ノートのフォルダに「${TASK_ROOT}/」がない）。`;
  const notes = [input.query ? `「${input.query}」で探した結果` : null, input.closedHidden > 0 ? `完了・取消の ${input.closedHidden} 件は除いています（include_closed: true で出します）` : null].filter(Boolean);
  const lines = [`プロジェクト「${input.project}」のタスク${notes.length > 0 ? `（${notes.join("。")}）` : ""}:`];
  lines.push(...(input.tasks.length > 0 ? input.tasks.map(taskListLine) : ["- なし"]));
  lines.push(`タスク候補（タスク化する前の思いつき。フォルダ: \`${input.candidateDir}\`。path はここからの相対パス）:`, ...(input.candidates.length > 0 ? input.candidates.map(candidateListLine) : ["- なし"]));
  if (input.pendingFolders > 0) lines.push(`取り込み待ちのフォルダが ${input.pendingFolders} つあります（取り込むのは利用者。ツールパネルの「タスク」で）。`);
  return lines.join("\n");
}

/** タスクのチャットの 1 行（read_task） */
export interface AiTaskChat {
  id: number;
  title: string;
  link: TaskLink | null;
  archived: boolean;
}

const LINK_SHORT: Record<TaskLink, string> = { direct: "直につないだ", inherited: "子チャット", file: "ファイルのチャット" };

/** read_task の結果（中身・確かめ・タスクのチャット・このチャットとのつながりと次にすること） */
export function taskDetailText(input: { project: string; view: AiTaskView; chats: readonly AiTaskChat[]; results: AiProposalResults; self: string }): string {
  const { view } = input;
  const chats = input.chats.map((c) => {
    const marks = [c.link && LINK_SHORT[c.link], c.archived && "アーカイブ済み"].filter(Boolean);
    return `  - チャット ID ${c.id}「${c.title}」${marks.length > 0 ? `（${marks.join("・")}）` : ""}`;
  });
  return [
    `タスク「${taskTitle(view.summary)}」（プロジェクト「${input.project}」）`,
    ...taskBodyLines(view, "read"),
    ...pendingLines(view.pending, ownProject),
    ...resultLines(input.results, ownProject),
    ...(chats.length > 0 ? ["- このタスクのチャット:", ...chats] : ["- このタスクのチャット: まだありません"]),
    input.self,
    nextStepHint(view.summary),
  ].join("\n");
}

/**
 * 指示に添えるタスクの文脈（いまの様子。前に届けた文と同じなら chat が添えない）。タスクにつながったチャットはタスクの中身・まだ押されていない確かめ・
 * 次にすること・使い方、つながっていなくてもこのチャットが出した押されていない確かめがあればそれを伝える（どちらもなければ null）。
 * 押した結果は入れない（proposalResultsContext で一度だけ。入れると、結果が載る回と消える回で文が 2 回変わり、そのたびに丸ごと添え直すため）。
 * projectOf: 共通のチャットがほかのプロジェクトに出した確かめの、番号の前に付けるプロジェクトの名前（省くと付けない）
 */
export function taskContext(input: { task: { view: AiTaskView; link: TaskLink } | null; otherPending: readonly TaskProposal[]; projectOf?: ProposalProjectOf }): string | null {
  const { task, otherPending, projectOf = ownProject } = input;
  if (!task) {
    const lines = pendingLines(otherPending, projectOf);
    return lines.length === 0 ? null : [CONTEXT_HEAD, "このチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:", ...lines].join("\n");
  }
  const { view, link } = task;
  return [
    CONTEXT_HEAD,
    `このチャットは、Kickoff のタスク「${taskTitle(view.summary)}」（ツールパネルの「タスク」の 1 件）の${LINK_TEXTS[link]}です。下はいまのタスクの中身です。`,
    ...taskBodyLines(view),
    ...pendingLines([...view.pending, ...otherPending], projectOf),
    nextStepHint(view.summary),
    ...USAGE_LINES,
  ].join("\n");
}

/** 指示に一度だけ添える、このチャットに関わる確かめの結果（押した・［しない］で閉じた。伝えるものがなければ null） */
export function proposalResultsContext(results: AiProposalResults, projectOf: ProposalProjectOf = ownProject): string | null {
  const lines = resultLines(results, projectOf);
  return lines.length === 0 ? null : [RESULTS_HEAD, ...lines].join("\n");
}
