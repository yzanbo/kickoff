// タスクの AI のツール（kickoff_chat の list_tasks・read_task・edit_candidate・create_task・edit_task・check_step・link_chat・propose_task）の、
// コア・画面・スマホで共有する名前・種類の引数と、記録の行に出す文。確かめを出したツールの結果には確かめの印（proposalMark）を書く
import { aiToolId, aiToolViewOf, type AiToolView } from "@shared/foundation/aiToolView";
import { TASK_STATE_LABELS, taskNumberLabel } from "@shared/chat/chatTask";
import { readTaskState } from "./legacyStates";
import { FINDING_STATUS_LABELS } from "./reviews";
import { AI_PROPOSAL_KINDS, PROPOSAL_KIND_LABELS } from "./types";

/**
 * タスク候補の変え方（edit_candidate の kind。add = 足す・move = タイトルか見出しを変える・trash = Kickoff のゴミ箱へ。
 * add_folder・rename_folder・trash_folder は見出し（タスク候補の中のフォルダ）を作る・名前を変える・中の候補ごと Kickoff のゴミ箱へ）
 */
export const CANDIDATE_EDIT_KINDS = ["add", "move", "trash", "add_folder", "rename_folder", "trash_folder"] as const;
export type CandidateEditKind = (typeof CANDIDATE_EDIT_KINDS)[number];
const CANDIDATE_EDIT_KIND_LABELS: Record<CandidateEditKind, string> = {
  add: "候補を足す",
  move: "候補を動かす",
  trash: "候補をゴミ箱へ",
  add_folder: "フォルダを作る",
  rename_folder: "フォルダの名前を変える",
  trash_folder: "フォルダをゴミ箱へ",
};
/** フォルダを指す変え方（行に出すのは見出し） */
const FOLDER_EDIT_KINDS: readonly unknown[] = ["add_folder", "rename_folder", "trash_folder"];

/**
 * タスクの変え方（edit_task の kind。edit_step・remove_step はチェックのないステップだけ（どのリストのものでも）。set_goal は完了条件の印を付け替える。
 * write_viewpoints はいまのレビューのまだ見ていない観点（☐）を丸ごと書き直す（☑ は残す）。add_viewpoint・edit_viewpoint・remove_viewpoint は観点を 1 つずつ
 * （直す・消すのは ☐ だけ）。new_review はいまのレビューを閉じて新しい回を始める。answer_finding はチャットで受けた答えを指摘に書き、select_findings は直す範囲の
 * ☑ を選んだ指摘だけに付け直す。add_github・remove_github は GitHub の PR・Issue の紐づけ。add_waits・remove_waits はほかのタスクの完了待ち（まとめて渡す）。
 * state は状態を移す（どの状態へも聞かずに移せる。レビュー中からは、確認へは終えて、ほかへは中断してから移す。flow.ts））
 */
export const TASK_EDIT_KINDS = [
  "add_step",
  "edit_step",
  "remove_step",
  "set_goal",
  "write_viewpoints",
  "add_viewpoint",
  "edit_viewpoint",
  "remove_viewpoint",
  "new_review",
  "add_finding",
  "update_finding",
  "answer_finding",
  "select_findings",
  "add_ref",
  "remove_ref",
  "add_github",
  "remove_github",
  "add_waits",
  "remove_waits",
  "rename",
  "cancel_reason",
  "state",
] as const;
export type TaskEditKind = (typeof TASK_EDIT_KINDS)[number];
const TASK_EDIT_KIND_LABELS: Record<TaskEditKind, string> = {
  add_step: "ステップを足す",
  edit_step: "ステップを直す",
  remove_step: "ステップを消す",
  set_goal: "完了条件にする",
  write_viewpoints: "レビューの観点を書き直す",
  add_viewpoint: "レビューの観点を足す",
  edit_viewpoint: "レビューの観点を直す",
  remove_viewpoint: "レビューの観点を消す",
  new_review: "レビューを新しい回にする",
  add_finding: "レビュー指摘を登録する",
  update_finding: "レビュー指摘を更新する",
  answer_finding: "レビュー指摘の答えを書く",
  select_findings: "直す指摘を選び直す",
  add_ref: "参考資料を足す",
  remove_ref: "参考資料を外す",
  add_github: "GitHub の PR・Issue を紐づける",
  remove_github: "GitHub の紐づけを外す",
  add_waits: "完了待ちを付ける",
  remove_waits: "完了待ちを外す",
  rename: "名前を変える",
  cancel_reason: "取消の理由を直す",
  state: "状態を移す",
};

/** チャットのつなぎ方（link_chat の action。つなぐ・外すのは呼んだチャットだけ） */
export const LINK_CHAT_ACTIONS = ["link", "unlink"] as const;

/** ツールの結果に書く、出した確かめの印（チャットの確かめのカードが、結果から確かめを引くために読む） */
export const proposalMark = (id: number) => `（確かめ ID: ${id}）`;

/** ツールの結果から、出した確かめの ID を読む（出せなかった・印がなければ null） */
export function proposalIdOf(result: string): number | null {
  const m = /（確かめ ID: (\d+)）/.exec(result);
  return m ? Number(m[1]) : null;
}

/** AI が新しく付けた完了待ち（待ちの ID は、人があとから付け直した待ちを古い行から外さないため。相手の番号は、待ちが外れたあとも行に出すため） */
export interface AddedWaits {
  projectId: number;
  /** 待つ側のタスクの番号 */
  number: number;
  waits: { id: number; number: number }[];
}

/** ツールの結果に書く、新しく付けた完了待ちの印（チャットの［外す］の行が、結果から待ちを引くために読む） */
export const waitsMark = ({ projectId, number, waits }: AddedWaits): string => `（完了待ちの印: ${projectId}/${number}/${waits.map((w) => `${w.id}:${w.number}`).join(",")}）`;

/** ツールの結果から、新しく付けた完了待ちを読む（付けていない・印がなければ null） */
export function waitsMarkOf(result: string): AddedWaits | null {
  const m = /（完了待ちの印: (\d+)\/(\d+)\/(\d+:\d+(?:,\d+:\d+)*)）/.exec(result);
  if (!m) return null;
  const waits = m[3]!.split(",").map((pair) => pair.split(":").map(Number));
  return { projectId: Number(m[1]), number: Number(m[2]), waits: waits.map(([id, number]) => ({ id: id!, number: number! })) };
}

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
/**
 * 指したプロジェクト（共通のチャットがほかのプロジェクトを指したときだけ project がある。省けば null）。
 * 行は記録の引数だけから作るので、ID で指したときは名前を引けず ID のまま出す
 */
const projectOf = (input: Record<string, unknown>): string | null =>
  typeof input.project === "number" && Number.isSafeInteger(input.project) && input.project > 0 ? `プロジェクト ID ${input.project}` : str(input.project) || null;
/** 引数の番号の表示（「0063」。ほかのプロジェクトを指していれば「kickoff 0063」。番号でなければ空） */
const numberOf = (input: Record<string, unknown>): string =>
  typeof input.number === "number" && Number.isSafeInteger(input.number) && input.number > 0 ? taskNumberLabel(input.number, projectOf(input)) : "";
/** 番号のない行の頭に、ほかのプロジェクトを指していれば「kickoff の」を付ける */
const inProject = (input: Record<string, unknown>, text: string): string => {
  const project = projectOf(input);
  return project === null ? text : text ? `${project} の${text}` : project;
};
/** 種類の呼び名（知らない値なら空） */
const labelOf = <K extends string>(labels: Record<K, string>, value: unknown): string => (typeof value === "string" && Object.hasOwn(labels, value) ? labels[value as K] : "");
const joinParts = (...parts: string[]): string => parts.filter(Boolean).join(" ");

/** 移す先の状態の名前（前の Kickoff で呼んだ記録の古い状態も、いまの名前で出す。知らない値なら空） */
const stateLabelOf = (value: unknown): string => {
  const state = readTaskState(value);
  return state === null ? "" : TASK_STATE_LABELS[state];
};

/** 完了待ちの相手の番号（add_waits は相手と理由の組・remove_waits は番号の並び） */
const waitNumbersOf = (input: Record<string, unknown>): string => {
  const list: unknown[] = input.kind === "add_waits" ? (Array.isArray(input.waits) ? input.waits.map((w: { number?: unknown } | null) => w?.number) : []) : Array.isArray(input.wait_numbers) ? input.wait_numbers : [];
  return list.flatMap((n) => (typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? [taskNumberLabel(n, null)] : [])).join("・");
};

/** edit_task の行の、行き先（状態・指摘の状態・完了待ちの相手。ほかの種類は空） */
function editTargetOf(input: Record<string, unknown>): string {
  switch (input.kind) {
    case "state":
      return stateLabelOf(input.state);
    case "update_finding":
      return labelOf(FINDING_STATUS_LABELS, input.finding_status);
    case "add_waits":
    case "remove_waits":
      return waitNumbersOf(input);
    default:
      return "";
  }
}

/** edit_task の行（「0063 状態を移す → 実装後レビュー待ち」「0063 レビュー指摘を更新する → 修正済み」「0145 完了待ちを付ける → 0126・0143」） */
function describeEditTask(input: Record<string, unknown>): string {
  const to = editTargetOf(input);
  return joinParts(numberOf(input), labelOf(TASK_EDIT_KIND_LABELS, input.kind), to && `→ ${to}`);
}

/** 一覧を読む（「「設計」・完了・取消も」。ほかのプロジェクトなら「kickoff の「設計」」） */
function describeListTasks(input: Record<string, unknown>): string {
  const query = str(input.query);
  return inProject(input, [query && `「${query}」`, input.include_closed === true && "完了・取消も"].filter(Boolean).join("・"));
}

/** タスク候補（「候補を足す: 見出し/タイトル」「候補を動かす: a.md」「フォルダの名前を変える: 案 → 設計」） */
function describeEditCandidate(input: Record<string, unknown>): string {
  const label = labelOf(CANDIDATE_EDIT_KIND_LABELS, input.kind);
  const folder = FOLDER_EDIT_KINDS.includes(input.kind) ? joinParts(str(input.heading), input.kind === "rename_folder" && str(input.name) ? `→ ${str(input.name)}` : "") : null;
  const target = folder ?? (input.kind === "add" ? [str(input.heading), str(input.title)].filter(Boolean).join("/") : str(input.path));
  return [label, inProject(input, target)].filter(Boolean).join(": ");
}

/** タスクを作る（名前か、タスク候補から） */
function describeCreateTask(input: Record<string, unknown>): string {
  const from = str(input.from_candidate);
  return inProject(input, from ? `タスク候補の「${from}」から` : str(input.name));
}

/** 確かめ（「0063 つなぎ替える」「タスク候補の a.md 候補を取消にする」） */
function describeProposeTask(input: Record<string, unknown>): string {
  const label = labelOf(PROPOSAL_KIND_LABELS, input.kind);
  const candidate = str(input.candidate_path);
  return joinParts(numberOf(input) || (candidate && inProject(input, `タスク候補の ${candidate}`)), label);
}

/** タスクのツールの表示（コアのツールの名前と title にも同じ値を使う） */
export const TASK_TOOLS = {
  list: aiToolViewOf("mcp__kickoff_chat__list_tasks", "タスクの一覧を見る", describeListTasks),
  read: aiToolViewOf("mcp__kickoff_chat__read_task", "タスクを読む", numberOf),
  candidate: aiToolViewOf("mcp__kickoff_chat__edit_candidate", "タスク候補を変える", describeEditCandidate),
  create: aiToolViewOf("mcp__kickoff_chat__create_task", "タスク化する", describeCreateTask),
  edit: aiToolViewOf("mcp__kickoff_chat__edit_task", "タスクを変える", describeEditTask),
  check: aiToolViewOf(
    "mcp__kickoff_chat__check_step",
    "ステップにチェック",
    (input) =>
      joinParts(numberOf(input), typeof input.step_id === "number" ? `ステップ ${input.step_id}` : typeof input.viewpoint_id === "number" ? `観点 ${input.viewpoint_id}` : "") +
      (input.checked === false ? "（外す）" : ""),
  ),
  link: aiToolViewOf("mcp__kickoff_chat__link_chat", "チャットをタスクにつなぐ", (input) => numberOf(input) + (input.action === "unlink" ? "（外す）" : "")),
  propose: aiToolViewOf("mcp__kickoff_chat__propose_task", "タスクの確かめを出す", describeProposeTask),
} as const;

/** タスクの機能のツールの表示の表 */
export const TASK_TOOL_VIEWS: readonly AiToolView[] = Object.values(TASK_TOOLS);

/** スマホの propose_task の行に添える文（スマホには押す確かめのカードを出さないので、押す場所を伝える） */
const PROPOSAL_ELSEWHERE_NOTE = "パソコンのタスクの画面で押せます";

/**
 * propose_task（と create_task）の結果で確かめを出せたか（結果が届いていて、失敗でなく、確かめの印がある）。パソコンはこのとき押す確かめのカードを出し
 * （tasks の contributes.ts の hasCard）、カードを出さないスマホはツールの行に押す場所を添える（proposalNoteOf）
 */
export function proposalMade(result: { content: string; is_error: boolean } | undefined): boolean {
  return result !== undefined && !result.is_error && proposalIdOf(result.content) !== null;
}

/** 確かめを出すツール（propose_task と、作ったタスクへのつなぎ替えを確かめる create_task） */
export const PROPOSING_TOOLS: readonly AiToolView[] = [TASK_TOOLS.propose, TASK_TOOLS.create];

/**
 * 確かめのカードを出さない所（スマホ）で、ツールの行に添える文。確かめを出すツールで確かめを出せたとき（proposalMade）だけで、
 * 前に出した、いまはなくした種類の propose_task（AI_PROPOSAL_KINDS のほか）には添えない（パソコンでも押せない「済み」になっているため）
 */
export function proposalNoteOf(toolName: string, input: Record<string, unknown>, result: { content: string; is_error: boolean }): string | null {
  if (!PROPOSING_TOOLS.some((t) => aiToolId(t) === toolName) || !proposalMade(result)) return null;
  const retired = toolName === aiToolId(TASK_TOOLS.propose) && !AI_PROPOSAL_KINDS.some((k) => k === input.kind);
  return retired ? null : PROPOSAL_ELSEWHERE_NOTE;
}
