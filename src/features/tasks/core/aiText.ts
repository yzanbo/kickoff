// AI に渡すタスクの文（送るたびに指示に添えるタスクの文脈と、AI のツールの結果）。純粋な関数で、場所の引き当てと
// AI に見せないノートの場所を除くのは呼ぶ側（aiView.ts）。どの AI にも同じ文を渡すので、ツールの名前は kickoff_chat の短い名前で書く
import { TASK_STATE_LABELS, formatTaskNumber, taskNumberLabel, type TaskLink } from "@shared/chat/chatTask";
import { stepProgress } from "@shared/tasks/flow";
import { proposalMark } from "@shared/tasks/tools";
import { INBOX_STATE_LABELS, PROPOSAL_KIND_LABELS, type InboxItem, type TaskProposal, type TaskStep, type TaskSummary } from "@shared/tasks/types";

/** AI に見せるタスクの中身（場所は引き当て済み。AI に見せないノートの場所を指す参考資料は除いてある） */
export interface AiTaskView {
  summary: TaskSummary;
  /** フォルダの絶対パス（見つからなければ null） */
  folder: string | null;
  steps: TaskStep[];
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
 * 前に伝えたものが分からないとき（read_task・送るたびの文脈で、コアを起動し直した・初めて送る・つながるタスクが変わった）に伝える、
 * 最近の確かめの結果の数
 */
export const RECENT_RESULTS = 3;

/** タスクの文脈の頭（家系などのほかの文脈と続けて渡るので、どこからが何かを書く） */
const CONTEXT_HEAD = "Kickoff からのタスクの文脈（利用者の発言ではありません。送るたびに Kickoff が書き直します）:";

/** ノート・ファイルの参考資料の先がないときに添える文（動かした・名前を変えたなら、AI が探して直せるように理由の例も書く） */
const REF_MISSING = "見つかりません。名前を変えた・動かした・消したなど";

/** 改行を空白にする（一覧の 1 行に収める） */
const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

/** 「0063 名前」 */
export const taskTitle = (t: { number: number; name: string }): string => `${formatTaskNumber(t.number)} ${t.name}`;

/** チャットとのつながり方（文脈の初めの文。AI が自分の立場を分かるように、画面の呼び名より詳しく書く） */
const LINK_TEXTS: Record<TaskLink, string> = {
  direct: "チャット（このタスクに直につないだ）",
  inherited: "子チャット（親のチャットのつながりを引き継いだ）",
  file: "チャット（タスクのフォルダの中のファイルのノートのチャット）",
};

/** 一覧の 1 行（「- 0063 名前［実行中・ステップ 3/12・確かめ待ち 1］」。取消は理由も） */
export function taskListLine(t: TaskSummary): string {
  const progress = stepProgress(t.steps_checked, t.steps_total);
  const marks = [TASK_STATE_LABELS[t.state], progress && `ステップ ${progress}`, t.pending_proposals > 0 && `確かめ待ち ${t.pending_proposals}`, t.folder_missing && "フォルダが見つからない"].filter(Boolean);
  const reason = t.state === "cancelled" && t.cancel_reason ? ` 取消の理由: ${oneLine(t.cancel_reason)}` : "";
  return `- ${taskTitle(t)}［${marks.join("・")}］${reason}`;
}

/** 受け箱の候補の 1 行（「- 見出し/タイトル.md」。済・取消・確かめ待ちと、AI が入れた候補は印を添える。画面の行の AI のバッジと同じく、人が入れたものには付けない） */
export function inboxListLine(item: InboxItem): string {
  const state = item.state === "open" ? "" : `［${INBOX_STATE_LABELS[item.state]}${item.cancel_reason ? ` 理由: ${oneLine(item.cancel_reason)}` : ""}］`;
  return `- ${item.path}${state}${item.pending_proposals > 0 ? `［確かめ待ち ${item.pending_proposals}］` : ""}${item.added_by === "ai" ? "［AI が入れた］" : ""}`;
}

/** 押された・［しない］で閉じた確かめ（同じ確かめは 1 つにし、押された時刻の新しい順。同じなら ID の大きい順） */
export function answeredProposals<P extends TaskProposal>(list: readonly P[]): P[] {
  return [...new Map(list.map((p) => [p.id, p])).values()]
    .filter((p) => p.status === "accepted" || p.status === "rejected")
    .sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? "") || b.id - a.id);
}

/**
 * 確かめの呼び名（「タスク 0063 の「済にする」（確かめ ID: 12）」）。project は共通のチャットがほかのプロジェクトに出した確かめのときのプロジェクトの名前で、
 * 番号・受け箱の前に付ける（「タスク kickoff 0063 の…」「kickoff の受け箱の候補「a.md」の…」）
 */
export function proposalText(p: TaskProposal, project: string | null = null): string {
  const inbox = `${project === null ? "" : `${project} の`}受け箱の候補「${p.inbox_path}」の`;
  const target = p.task_number !== null ? `タスク ${taskNumberLabel(p.task_number, project)} の` : p.inbox_path !== null ? inbox : "";
  return `${target}「${PROPOSAL_KIND_LABELS[p.payload.kind]}」${proposalMark(p.id)}`;
}

/** 確かめのプロジェクトの名前（ほかのプロジェクトの確かめだけ。自分のプロジェクトなら null。proposalText の project） */
type ProposalProjectOf = (p: TaskProposal) => string | null;

const ownProject: ProposalProjectOf = () => null;

/** 押した結果の行（押した・［しない］で閉じた） */
const resultLine = (p: TaskProposal, projectOf: ProposalProjectOf): string =>
  `  - ${proposalText(p, projectOf(p))}→ ${p.status === "accepted" ? "利用者が押しました" : "利用者は［しない］で閉じました"}`;

/** まだ押されていない確かめと、確かめの結果の行（どちらもなければ空） */
function proposalLines(pending: readonly TaskProposal[], results: AiProposalResults, projectOf: ProposalProjectOf = ownProject): string[] {
  const lines: string[] = [];
  if (pending.length > 0) lines.push("- まだ押されていない確かめ（押すのは利用者）:", ...pending.map((p) => `  - ${proposalText(p, projectOf(p))}`));
  if (results.list.length > 0)
    lines.push(results.recent ? "- 最近の確かめの結果（前に伝えたものを含むことがあります）:" : "- 前に送ったあとの確かめの結果:", ...results.list.map((p) => resultLine(p, projectOf)));
  return lines;
}

/** ステップの行（「  - [x] ID 12: 文（AI がチェック）」） */
function stepLine(step: TaskStep): string {
  const by = step.checked_by === null ? "" : step.checked_by === "ai" ? "（AI がチェック）" : "（人がチェック）";
  return `  - [${step.checked_at === null ? " " : "x"}] ID ${step.id}: ${oneLine(step.text)}${by}`;
}

/** タスクの中身の行（文脈と read_task で同じ。確かめは呼ぶ側が足す） */
export function taskBodyLines(v: AiTaskView): string[] {
  const t = v.summary;
  const lines = [`- 状態: ${TASK_STATE_LABELS[t.state]}（ステップは${t.steps_confirmed_at === null ? "確定前" : "確定済み"}）`];
  if (t.cancel_reason) lines.push(`- ${t.state === "cancelled" ? "取消の理由" : "前に取消にしたときの理由"}: ${oneLine(t.cancel_reason)}`);
  lines.push(v.folder === null ? "- フォルダ: 見つかりません（名前を変えた・動かした・ゴミ箱に入れたなど。利用者に確かめてください）" : `- フォルダ（資料の置き場。中の資料は要るときに読む）: \`${v.folder}\``);
  if (v.steps.length === 0) lines.push("- ステップ: まだありません");
  else lines.push("- ステップ（[x] はチェック済み。最後の行が完了条件）:", ...v.steps.map(stepLine));
  if (v.refs.length > 0) lines.push("- 参考資料:", ...v.refs.map((r) => `  - ID ${r.id} ${r.where}${r.missing ? `（${REF_MISSING}）` : ""}${r.memo ? ` — ${oneLine(r.memo)}` : ""}`));
  return lines;
}

/** list_tasks の結果（タスク・受け箱の候補・取り込み待ちの数） */
export function taskListText(input: {
  project: string;
  /** 「タスク/」がない（まだタスクがない） */
  empty: boolean;
  query: string | null;
  tasks: readonly TaskSummary[];
  /** 済・取消で除いたタスクの数（include_closed なら 0） */
  closedHidden: number;
  inbox: readonly InboxItem[];
  /** 受け箱のフォルダの絶対パス */
  inboxDir: string;
  pendingFolders: number;
}): string {
  if (input.empty) return `プロジェクト「${input.project}」には、まだタスクがありません（ノートのフォルダに「タスク/」がない）。`;
  const notes = [input.query ? `「${input.query}」で探した結果` : null, input.closedHidden > 0 ? `済・取消の ${input.closedHidden} 件は除いています（include_closed: true で出します）` : null].filter(Boolean);
  const lines = [`プロジェクト「${input.project}」のタスク${notes.length > 0 ? `（${notes.join("。")}）` : ""}:`];
  lines.push(...(input.tasks.length > 0 ? input.tasks.map(taskListLine) : ["- なし"]));
  lines.push(`受け箱（タスクにする前の候補。フォルダ: \`${input.inboxDir}\`。path はここからの相対パス）:`, ...(input.inbox.length > 0 ? input.inbox.map(inboxListLine) : ["- なし"]));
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
  const hint = nextStepHint(view);
  return [
    `タスク「${taskTitle(view.summary)}」（プロジェクト「${input.project}」）`,
    ...taskBodyLines(view),
    ...proposalLines(view.pending, input.results),
    ...(chats.length > 0 ? ["- このタスクのチャット:", ...chats] : ["- このタスクのチャット: まだありません"]),
    input.self,
    ...(hint ? [hint] : []),
  ].join("\n");
}

/** 状態ごとに、次にすることの 1 行（なければ null） */
function nextStepHint(v: AiTaskView): string | null {
  const t = v.summary;
  switch (t.state) {
    case "considering":
      return "- 検討中のタスクです。実行を頼まれたら、先にステップを下書きして、タスク化の確かめ（propose_task の confirm_steps）を出してください。";
    case "ready":
      return "- 実行待ちのタスクです。作業を始めるときは edit_task の start で実行中にしてください。";
    case "running":
      return t.steps_total > 0 && t.steps_checked === t.steps_total ? "- ステップは全部チェック済みです。終わったなら、済の確かめ（propose_task の done）を出してください。" : null;
    case "done":
    case "cancelled":
      return `- このタスクは${TASK_STATE_LABELS[t.state]}です。続きを頼まれたら、戻すか利用者に聞き、戻すなら戻す確かめ（propose_task の restore）を出してください。`;
  }
}

/** 使い方の行（タスクにつながったチャットだけ） */
const USAGE_LINES = [
  "- ステップを 1 つ終えたら、すぐ check_step でチェックを入れてください（聞かずに使う。利用者の画面にすぐ出ます）。",
  "- ステップは確定前なら edit_task で書く・直す。確定したあとは足すだけで、消す・書き換えるは propose_task の edit_steps で確かめを出してください。",
  "- タスク化・済・取消・戻すは propose_task で確かめを出してください（押すのは利用者。出したら待たずに作業を続け、結果は次に送るときにこの文脈で伝わります）。",
];

/**
 * 送るたびに指示に添えるタスクの文脈。タスクにつながったチャットはタスクの中身と使い方、つながっていなくても
 * このチャットが出した確かめがあればそれを伝える（どちらもなければ null で、添えない）。
 * projectOf: 共通のチャットがほかのプロジェクトに出した確かめの、番号の前に付けるプロジェクトの名前（省くと付けない）
 */
export function taskContext(input: { task: { view: AiTaskView; link: TaskLink } | null; otherPending: readonly TaskProposal[]; results: AiProposalResults; projectOf?: ProposalProjectOf }): string | null {
  const { task, otherPending, results, projectOf } = input;
  if (!task) {
    const lines = proposalLines(otherPending, results, projectOf);
    return lines.length === 0 ? null : [CONTEXT_HEAD, "このチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:", ...lines].join("\n");
  }
  const { view, link } = task;
  const hint = nextStepHint(view);
  return [
    CONTEXT_HEAD,
    `このチャットは、Kickoff のタスク「${taskTitle(view.summary)}」（ツールパネルの「タスク」の 1 件）の${LINK_TEXTS[link]}です。下はいまのタスクの中身です。`,
    ...taskBodyLines(view),
    ...proposalLines([...view.pending, ...otherPending], results, projectOf),
    ...(hint ? [hint] : []),
    ...USAGE_LINES,
  ].join("\n");
}
