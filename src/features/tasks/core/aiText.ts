// AI に渡すタスクの文（指示に添えるタスクの文脈・確かめの結果と、AI のツールの結果）。純粋な関数で、場所の引き当てと
// AI に見せないノートの場所を除くのは呼ぶ側（aiView.ts）。どの AI にも同じ文を渡すので、ツールの名前は kickoff_chat の短い名前で書く
import { TASK_STATE_LABELS, taskNumberLabel, taskTitle, type TaskLink } from "@shared/chat/chatTask";
import { standingContextGone, standingContextHead } from "@shared/chat/prompts";
import type { TaskGitHubLink, TaskGitHubLinkState } from "@shared/tasks/githubLinks";
import { stepProgress } from "@shared/tasks/flow";
import type { TaskReview, TaskReviewFinding } from "@shared/tasks/reviews";
import { roundSummary, stepRounds } from "@shared/tasks/steps";
import { proposalMark } from "@shared/tasks/tools";
import { CANDIDATE_STATE_LABELS, PROPOSAL_KIND_LABELS, type CandidateItem, type TaskProposal, type TaskStep, type TaskSummary } from "@shared/tasks/types";
import { githubLinkLines, type GitHubLineOptions } from "./aiGitHubText";
import { reviewLines } from "./aiReviewText";

/** AI に見せるタスクの中身（場所は引き当て済み。AI に見せないノートの場所を指す参考資料は除いてある） */
export interface AiTaskView {
  summary: TaskSummary;
  /** フォルダの絶対パス（見つからなければ null） */
  folder: string | null;
  /** ステップ（前の回も。文は回ごとにまとめ、いまの回を詳しく・前の回は数だけにする） */
  steps: TaskStep[];
  /** レビューの回（省略時は空） */
  reviews?: TaskReview[];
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
 * 一覧の 1 行（「- 0063 名前［実行中・2 回目・ステップ 3/12・押されていない確かめ 1］」。進みはいまの回で、レビュー中はレビューのリスト。
 * 完了から戻したタスクは回数、取消は理由も）
 */
export function taskListLine(t: TaskSummary): string {
  const progress = stepProgress(t.steps_checked, t.steps_total);
  const progressLabel = t.state === "review_fixing" ? "指摘修正" : t.state === "reviewing" ? "レビュー" : "ステップ";
  const marks = [
    TASK_STATE_LABELS[t.state],
    t.round > 1 && `${t.round} 回目`,
    t.fix_count > 0 && `完了から戻した ${t.fix_count} 回`,
    progress && `${progressLabel} ${progress}`,
    t.open_findings_count > 0 && `未対応指摘 ${t.open_findings_count}`,
    t.pending_proposals > 0 && `押されていない確かめ ${t.pending_proposals}`,
    t.folder_missing && "フォルダが見つからない",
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
 * 確かめの呼び名（「タスク 0063 の「完了にする」（確かめ ID: 12）」）。project は共通のチャットがほかのプロジェクトに出した確かめのときのプロジェクトの名前で、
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

/** ステップの行（「  - [x] ID 12: 文（AI がチェック）」） */
function stepLine(step: TaskStep): string {
  const by = step.checked_by === null ? "" : step.checked_by === "ai" ? "（AI がチェック）" : "（人がチェック）";
  return `  - [${step.checked_at === null ? " " : "x"}] ID ${step.id}: ${oneLine(step.text)}${by}`;
}

/** いまの回のステップの行（実行のリストと、あるか・レビューの番ならレビューのリスト。前の回は要約） */
function stepLines(v: AiTaskView): string[] {
  const t = v.summary;
  const rounds = stepRounds(v.steps, t.round);
  const current = rounds.at(-1)!;
  const head = t.round > 1 ? `${t.round} 回目の` : "";
  const lines =
    current.run.length === 0
      ? [`- ${head}実行のリスト: まだありません`]
      : [`- ${head}実行のリスト（[x] はチェック済み。最後の行が完了条件）:`, ...current.run.map(stepLine)];
  if (current.review.length > 0) lines.push(`- ${head}レビューのリスト（レビューで見る観点）:`, ...current.review.map(stepLine));
  else if (t.state === "reviewing") lines.push(`- ${head}レビューのリスト: まだありません（edit_task の write_review_steps で見る観点を書く）`);
  // 前の回は数だけ（見つけたことはレビューのファイルに残る）
  if (rounds.length > 1) lines.push(`- 前の回（変えられない）: ${rounds.slice(0, -1).map((r) => `${r.round} 回目（${roundSummary(r)}）`).join("・")}`);
  return lines;
}

/** タスクの中身の行（文脈と read_task で同じ。確かめは呼ぶ側が足す。GitHub の聞けない理由は read_task だけ） */
export function taskBodyLines(v: AiTaskView, github: GitHubLineOptions = { reasons: false }): string[] {
  const t = v.summary;
  const lines = [`- 状態: ${TASK_STATE_LABELS[t.state]}（実行のリストは${t.steps_confirmed_at === null ? "確定前" : "確定済み"}）`];
  if (t.cancel_reason) lines.push(`- ${t.state === "cancelled" ? "取消の理由" : "前に取消にしたときの理由"}: ${oneLine(t.cancel_reason)}`);
  lines.push(v.folder === null ? "- フォルダ: 見つかりません（名前を変えた・動かした・ゴミ箱に入れたなど。利用者に確かめてください）" : `- フォルダ（資料の置き場。中の資料は要るときに読む）: \`${v.folder}\``);
  lines.push(...stepLines(v));
  lines.push(...reviewLines(t, v.reviews ?? [], v.findings ?? []));
  lines.push(...githubLinkLines(v.githubLinks ?? [], v.githubStates, github));
  if (v.refs.length > 0) lines.push("- 参考資料:", ...v.refs.map((r) => `  - ID ${r.id} ${r.where}${r.missing ? `（${REF_MISSING}）` : ""}${r.memo ? ` — ${oneLine(r.memo)}` : ""}`));
  return lines;
}

/** list_tasks の結果（タスク・タスク候補・取り込み待ちの数） */
export function taskListText(input: {
  project: string;
  /** 「タスク/」がない（まだタスクがない） */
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
  if (input.empty) return `プロジェクト「${input.project}」には、まだタスクがありません（ノートのフォルダに「タスク/」がない）。`;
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
    ...taskBodyLines(view, { reasons: true }),
    ...pendingLines(view.pending, ownProject),
    ...resultLines(input.results, ownProject),
    ...(chats.length > 0 ? ["- このタスクのチャット:", ...chats] : ["- このタスクのチャット: まだありません"]),
    input.self,
    nextStepHint(view),
  ].join("\n");
}

/** レビューのファイルの名前の並び（タスクのフォルダの中） */
const REVIEW_FILE_NAMES = "`レビュー.md`・`レビュー 2.md`…";
/** レビューの指摘を書くファイルの決まり（頼み方の既定の文と同じ） */
const REVIEW_FILES = "タスクのフォルダの `レビュー.md`（もうあれば `レビュー 2.md`・`レビュー 3.md` と次の番号。同じレビューの続きなら、そのレビューで書いたファイル）";

/** 状態ごとに、次にすることの 1 行 */
function nextStepHint(v: AiTaskView): string {
  const t = v.summary;
  switch (t.state) {
    case "considering":
      return t.round > 1
        ? `- 直しの ${t.round} 回目の検討中です。いちばん新しいレビューのファイル（${REVIEW_FILE_NAMES}の番号の大きいもの）の指摘をもとに、新しい回の実行のステップを下書きして、実行待ちにする確かめ（propose_task の confirm_steps）を出してください。`
        : "- 検討中のタスクです。実行を頼まれたら、先にステップを下書きして、実行待ちにする確かめ（propose_task の confirm_steps）を出してください。";
    case "ready":
      return "- 実行待ちのタスクです。作業を始めるときは edit_task の state で実装中（running）にしてください。";
    case "running":
      return t.steps_total > 0 && t.steps_checked === t.steps_total
        ? "- ステップは全部チェック済みです。作業を終えたなら、edit_task の state でレビュー待ち（review_waiting）にしてください（聞かずに移す）。"
        : "- 作業を終えたら（ステップに全部チェックを入れたら）、edit_task の state でレビュー待ち（review_waiting）にしてください（聞かずに移す）。";
    case "review_waiting":
      return t.needs_re_review
        ? "- 指摘修正後のレビュー待ちです（再レビューを済ませるまで完了できません）。再レビューを頼まれたら edit_task の state でレビュー中（reviewing）にしてから始め、方針から直すよう頼まれたら検討中（considering）へ戻してください。"
        : "- レビュー待ちです（レビューを頼むか、そのまま完了にするかは利用者が決めます）。レビューを頼まれたら edit_task の state でレビュー中（reviewing）にしてから始め、直すよう頼まれたら検討中（considering）へ戻してください。";
    case "reviewing":
      return `- レビュー中です。始めにいまの回のレビューのリストに見る観点を書き（edit_task の write_review_steps）、見たら check_step でチェックを入れます。見つけた問題は edit_task の add_finding で登録し、修正済みの指摘に同じ問題が残っていれば edit_task の update_finding（finding_status: open）で再指摘します。必要に応じて${REVIEW_FILES}にもまとめ、要点をチャットにも答えてください。終えたら edit_task の state で確認待ち（confirming）にしてください（聞かずに移す）。`;
    case "confirming":
      return "- 確認待ちです（利用者がレビュー指摘を読み、指摘を選んで修正するか、見送るか、完了にするかを決めます）。追加要件や方針見直しで直すよう頼まれたら edit_task の state で検討中（considering）へ戻してください。";
    case "review_fixing":
      return t.fix_selected_total > 0 && t.fix_selected_done >= t.fix_selected_total
        ? "- 選んだレビュー指摘の対応が全部済みました。作業を終えたら、edit_task の state でレビュー待ち（review_waiting）に戻してください（聞かずに移す）。"
        : "- レビュー指摘修正中です。今回修正対象として選ばれた指摘だけを直し（実装の回と確定済みステップは変えない）、1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにしてください。全部終えたら edit_task の state でレビュー待ち（review_waiting）に戻してください。";
    case "done":
      return "- このタスクは完了です。続き・直しを頼まれたら、edit_task の state で確認待ち（confirming。もう一度見る）か検討中（considering。直す）へ戻してください。";
    case "cancelled":
      return "- このタスクは取消です。続きを頼まれたら、戻すか利用者に聞き、戻すなら戻す確かめ（propose_task の restore）を出してください。";
  }
}

/** 使い方の行（タスクにつながったチャットだけ） */
const USAGE_LINES = [
  "- ステップを 1 つ終えたら（レビューのリストは 1 つ見たら）、すぐ check_step でチェックを入れてください（聞かずに使う。利用者の画面にすぐ出ます）。",
  "- 変えられるのはいまの回のステップだけです。実行のリストは確定前なら edit_task で書く・直す。確定したあとは足すだけで、消す・書き換えるは propose_task の edit_steps で確かめを出してください。レビューのリストはいつでも edit_task で直せます（step_kind: review）。",
  "- 実行待ちにする・取消・取消から戻すは propose_task で確かめを出してください（押すのは利用者。出したら待たずに作業を続け、結果は次に送るときに Kickoff が知らせます）。完了にするのは利用者だけです。",
  "- このタスクの作業で PR・Issue を作ったら、聞かずに edit_task の add_github でこのタスクに紐づけてください。ほかの PR・Issue の紐づけと外す（remove_github）のは、頼まれたときだけです。",
];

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
    nextStepHint(view),
    ...USAGE_LINES,
  ].join("\n");
}

/** 指示に一度だけ添える、このチャットに関わる確かめの結果（押した・［しない］で閉じた。伝えるものがなければ null） */
export function proposalResultsContext(results: AiProposalResults, projectOf: ProposalProjectOf = ownProject): string | null {
  const lines = resultLines(results, projectOf);
  return lines.length === 0 ? null : [RESULTS_HEAD, ...lines].join("\n");
}
