// 片付けの選び（チャットの扱い・ワークツリーとブランチごとの残す/消す）の計算: 選択肢・注意・結果の文。
// 部品は ClosingFields.tsx、送る形は closingPicksModel.ts、選びを持って送るのは useClosing.ts、GitHub 側は remoteChecksModel.ts。何が残っているか（計画）はコアの tasks/core/closing/plan.ts
import type { ChatCleanupAction } from "@shared/chat/chatCleanup";
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { movingFromNote } from "@shared/chat/chatLive";
import { ARCHIVED_EXPIRY_NOTE } from "@shared/chat/expiry";
import { pinnedIncludedNote } from "@shared/chat/family";
import { closingKey, worktreeNameOf, type BranchDrift, type BranchItem, type ClosingBody, type ClosingFailure, type ClosingItem, type ClosingPlan, type ClosingResult, type OtherTask, type WorktreeItem } from "@shared/tasks/closing";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { closeTerminalsCheck, composeDownCheck, dropConnectionsCheck, lossNotes, type RemovalCheck } from "@shared/worktrees/removal";
import { remoteOnlyAbout, remoteViewOf, type RemoteChecks, type RemoteCheckView } from "./remoteChecksModel";

/** どうするか（folder = ワークツリーだけ・both = ブランチも。ワークツリーのないブランチは keep と both だけ、ブランチから外れたワークツリーは both がない） */
export type ClosingChoice = "keep" | "folder" | "both";

/** 一緒に消せるもの（送る形の項目の名前） */
export type ExtraKey = "down_volumes" | "drop_db_connections" | "close_terminals";

/** 1 つの選び（folder・branch = 選んだときのフォルダの様子とブランチ。ワークツリーでなければ null。extras は触ったものだけを持つ。はじめはどれも入っている。
 * remote_tip = GitHub 側も消すと選んだときに見た、そこの先のコミット。選んでいなければ null） */
export interface ItemSelection {
  choice: ClosingChoice;
  folder: WorktreeItem["folder"] | null;
  branch: string | null;
  extras: Partial<Record<ExtraKey, boolean>>;
  remote_tip: string | null;
}

/** 選び（items は closingKey ごと。計画を取り直しても、同じものの選びは残る） */
export interface ClosingSelection {
  chats: ChatCleanupAction;
  items: Readonly<Record<string, ItemSelection>>;
}

export const NO_SELECTION: ClosingSelection = { chats: "keep", items: {} };

/** 手元にあるもの */
export type LocalItem = WorktreeItem | BranchItem;

const lookOf = (item: ClosingItem): Pick<ItemSelection, "folder" | "branch"> => (item.kind === "worktree" ? { folder: item.folder, branch: item.branch } : { folder: null, branch: null });
const selectionOf = (s: ClosingSelection, item: ClosingItem): ItemSelection => s.items[closingKey(item)] ?? { choice: "keep", ...lookOf(item), extras: {}, remote_tip: null };

/**
 * いまの様子で読んだ選び。選んだあとでフォルダの様子かブランチが変わったら「残す」と読む（「記録だけ片付ける」を選んだあとでフォルダが戻ると、
 * 同じ選びがフォルダごと消すことになり、ブランチが替わると、見ていないブランチを消すことになるため）。選択肢にない選びも「残す」と読む
 * （どれにも印のない見た目のまま消さないため。見た目・送る形・押せない理由は、どれもこれで読む）
 */
export const effectiveOf = (s: ClosingSelection, item: ClosingItem): ItemSelection => {
  const selected = selectionOf(s, item);
  const look = lookOf(item);
  return selected.folder === look.folder && selected.branch === look.branch && choicesOf(item).some(([value]) => value === selected.choice) && !(selected.choice === "both" && movingNoteOf(item) !== null) ? selected : { ...selected, choice: "keep" };
};

const withItem = (s: ClosingSelection, item: ClosingItem, patch: Partial<ItemSelection>): ClosingSelection => ({ ...s, items: { ...s.items, [closingKey(item)]: { ...selectionOf(s, item), ...patch } } });

export const withChoice = (s: ClosingSelection, item: ClosingItem, choice: ClosingChoice): ClosingSelection => withItem(s, item, { choice, ...lookOf(item), remote_tip: null });

/** GitHub 側も消すか（tip = 見せた先のコミット。消さないなら null） */
export const withRemote = (s: ClosingSelection, item: ClosingItem, tip: string | null): ClosingSelection => withItem(s, item, { remote_tip: tip });

export const withExtra = (s: ClosingSelection, item: ClosingItem, key: ExtraKey, on: boolean): ClosingSelection => withItem(s, item, { extras: { ...selectionOf(s, item).extras, [key]: on } });

/** 1 つの欄 */
export interface ClosingItemView {
  title: string;
  /** 見出しに添える場所（なければ null） */
  path: string | null;
  choice: ClosingChoice;
  /** 選択肢（GitHub 側だけのブランチは、remote のチェックだけで選ぶので空） */
  options: { value: ClosingChoice; label: string; disabled: boolean }[];
  /** 選ぶ前から添えること（どういうものが残っているか・消すほうを選べない理由） */
  about: string[];
  /** 消すほうを選んだときの注意（残すなら空） */
  notes: string[];
  /** 一緒に消せるもののチェック（文は消す確認のダイアログと同じ。残すなら空） */
  extras: { key: ExtraKey; label: string; help: string; checked: boolean }[];
  /** GitHub 側を消すチェック（ブランチも消すと選んだときと、GitHub 側だけのブランチに出す。出さなければ null） */
  remote: (RemoteCheckView & { label: string }) | null;
  /** チェックの代わりに薄く添える、GitHub 側の様子 */
  remoteLines: string[];
}

/** 項目の呼び名 */
export const nameOf = (item: ClosingItem): string => (item.kind === "worktree" ? worktreeNameOf(item) : item.branch);

/** ブランチを消せない理由（移る予約の元に選ばれている。ワークツリーだけなら消せる。なければ null） */
const movingNoteOf = (item: ClosingItem): string | null =>
  item.kind === "remote_branch" || item.branch === null || item.moving_from === null ? null : movingFromNote(item.branch, item.moving_from);

/** 消すほうを選べない理由 */
export function lockedReasonOf(item: ClosingItem): string | null {
  if (item.kind !== "worktree") return null;
  if (item.missing_volume !== null) return `フォルダのあるディスク「${item.missing_volume}」が見えません。外れているかもしれないので、つなぎ直すまで片付けられません`;
  if (item.locked) return "ロックされているので消せません（git worktree lock）";
  return item.working ? "ここを使うチャットが作業中なので消せません" : null;
}

const taskText = (t: OtherTask): string => `${t.project === null ? "" : `${t.project} の `}${formatTaskNumber(t.number)} ${t.name}`;

const DRIFT_NOTES: Record<BranchDrift, string | null> = {
  same: null,
  added: "最後の作業のあとに、コミットが足されています",
  other: "別の作業に使われているかもしれません",
  unknown: "このタスクで使ったときのコミットが分からないので、別の作業に使われているかもしれません",
};

/** 選ぶ前から添えること */
function aboutOf(item: ClosingItem, checks: RemoteChecks): string[] {
  const { also_in } = item;
  const lines = [
    item.kind === "branch" && "このタスクで使ったブランチが、手元に残っています",
    item.kind === "worktree" && item.used_before && "このタスクで使っていました",
    item.kind === "worktree" && item.folder === "missing" && item.missing_volume === null && "フォルダが見つかりません。別の場所へ移しただけなら、片付けずに「git worktree repair 移した先」で直せます",
    item.kind === "worktree" && item.folder === "replaced" && "この場所には、別のフォルダがあります。片付けるのは Git の記録とブランチだけで、いまあるフォルダには触りません",
    item.kind === "remote_branch" ? remoteOnlyAbout(item, checks) : DRIFT_NOTES[item.drift],
    also_in.length > 0 && `ほかのタスク（${also_in.map(taskText).join("・")}）でも使っています`,
    lockedReasonOf(item),
    movingNoteOf(item),
  ];
  return lines.filter((line): line is string => typeof line === "string");
}

/** ほかに使っているチャットの注意 */
function othersNotes({ tasks, chats, waiting }: WorktreeItem["others"]): string[] {
  if (chats === 0) return [];
  return [
    `ほかのチャット ${chats} 件もここを使っています${tasks.length > 0 ? `（タスク: ${tasks.map(taskText).join("・")}）` : ""}。消すと本体へ移ります。`,
    ...(waiting > 0 ? [`再開を待っているチャット ${waiting} 件の再開も取り消します。`] : []),
  ];
}

const extraChecksOf = (item: WorktreeItem): [ExtraKey, RemovalCheck | null][] => [
  ["down_volumes", composeDownCheck(item.extras.compose_names)],
  ["drop_db_connections", dropConnectionsCheck(item.extras.db_connections)],
  ["close_terminals", closeTerminalsCheck(item.extras.terminals)],
];

type Choices = readonly [ClosingChoice, string][];
const KEEP: Choices[number] = ["keep", "残す"];
const BRANCH_CHOICES: Choices = [KEEP, ["both", "消す"]];
const FOLDER_CHOICES: Choices = [KEEP, ["folder", "ワークツリーだけ消す"], ["both", "ワークツリーとブランチを消す"]];
const DETACHED_CHOICES: Choices = [KEEP, ["folder", "ワークツリーを消す"]];
const RECORD_CHOICES: Choices = [KEEP, ["folder", "記録だけ片付ける"], ["both", "記録とブランチを消す"]];

function choicesOf(item: ClosingItem): Choices {
  if (item.kind === "remote_branch") return [];
  if (item.kind === "branch") return BRANCH_CHOICES;
  if (item.folder !== "present") return RECORD_CHOICES.filter(([value]) => value !== "both" || item.branch !== null);
  return item.branch === null ? DETACHED_CHOICES : FOLDER_CHOICES;
}

/** 消すほうを選んだときの注意 */
const notesOf = (item: LocalItem, choice: ClosingChoice): string[] => [
  ...lossNotes(item.loss, { deleteBranch: choice === "both" }),
  ...(choice === "both" && (item.kind === "branch" || item.folder !== "present") ? [`ブランチはゴミ箱に入りますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`] : []),
  ...(item.kind === "worktree" ? othersNotes(item.others) : []),
];

/** GitHub 側を消すと戻せないことの注意 */
const remoteNoteOf = (item: ClosingItem): string =>
  item.kind === "remote_branch" ? "GitHub 側のブランチは、消すと Kickoff からは戻せません。" : "ゴミ箱から戻せるのは手元のブランチだけです。GitHub 側のブランチと、追いかけ先の設定は戻りません。";

const TITLES: Record<ClosingItem["kind"], string> = { worktree: "ワークツリー", branch: "ブランチ", remote_branch: "GitHub 側のブランチ" };

export function closingItemView(item: ClosingItem, selection: ClosingSelection, checks: RemoteChecks): ClosingItemView {
  const { choice, extras, remote_tip } = effectiveOf(selection, item);
  const { check, lines: remoteLines } = choice === "both" || item.kind === "remote_branch" ? remoteViewOf(item, checks, remote_tip) : { check: null, lines: [] };
  const locked = lockedReasonOf(item) !== null;
  return {
    title: `${TITLES[item.kind]}「${nameOf(item)}」`,
    path: item.kind === "worktree" ? item.path : null,
    choice,
    options: choicesOf(item).map(([value, label]) => ({ value, label, disabled: value !== "keep" && (locked || (value === "both" && movingNoteOf(item) !== null)) })),
    about: aboutOf(item, checks),
    notes: [...(choice === "keep" || item.kind === "remote_branch" ? [] : notesOf(item, choice)), ...(check?.checked ? [remoteNoteOf(item)] : [])],
    extras:
      choice === "keep" || item.kind !== "worktree"
        ? []
        : extraChecksOf(item).flatMap(([key, check]) => {
            if (check === null) return [];
            const checked = extras[key] ?? check.initial;
            return [{ key, label: check.label, help: check.help(checked), checked }];
          }),
    remote: check && { ...check, label: item.kind === "remote_branch" ? "GitHub 側のブランチを消す" : "GitHub 側のブランチも消す" },
    remoteLines,
  };
}

/** 計画に出ているワークツリーに、使うチャットが加わった・離れたか（chat = 知らせの来たチャットのいまの様子） */
export const changesUsers = (plan: ClosingPlan, chat: { id: number; worktree_path: string | null }): boolean =>
  plan.items.some((i) => i.kind === "worktree" && i.users.includes(chat.id) !== (i.path === chat.worktree_path));

/** 計画に出ているワークツリーの「作業中」が、このチャットの作業の始まり・終わりで変わりうるか */
export const changesWorking = (plan: ClosingPlan, chatId: number, busy: boolean): boolean => plan.items.some((i) => i.kind === "worktree" && i.users.includes(chatId) && i.working !== busy);

/** チャットの扱いの添え書き（作業中のものを残すのはコア。pinned = 固定しているものの数） */
export function chatCleanupHelpOf(action: ChatCleanupAction, pinned: number): string {
  if (action === "keep") return "チャットは一覧に残ります。";
  const note = `作業中のものは残します。${pinnedIncludedNote(pinned)}`;
  if (action === "archive") return `一覧から隠れます。${note}${ARCHIVED_EXPIRY_NOTE}`;
  return `子チャット（アーカイブ済みも）と一緒に、すぐゴミ箱に入ります。${TRASH_KEEP_DAYS} 日以内なら戻せます。${note}`;
}

/** 再開を待っているチャットの注意（to = 片付けたあとの状態。null = いまのまま） */
export const waitingNoteOf = (waiting: number, to: ClosingBody["to"]): string | null =>
  waiting === 0 ? null : `再開を待っているチャットが ${waiting} 件あります。${to === null ? "片付ける" : `${TASK_STATE_LABELS[to]}にする`}と、再開を取り消します。`;

/** 作業中なので、アーカイブも削除もせずに残したチャットの行 */
export const keptChatsLines = (names: readonly string[]): string[] => (names.length === 0 ? [] : [`作業中なので、そのまま残しました: ${names.join("・")}`]);

/** できなかったことの 1 行 */
export function closingFailureLine({ kind, name, reason }: ClosingFailure): string {
  if (kind === "worktree") return `ワークツリー「${name}」を消せませんでした: ${reason}`;
  if (kind === "branch") return `ブランチ「${name}」を消せませんでした: ${reason}`;
  // 理由の文に、消えたことと戻し方が書いてある
  if (kind === "trash_copy") return reason;
  if (kind === "remote_branch") return `GitHub 側のブランチ「${name}」を消し始められませんでした: ${reason}`;
  if (kind === "move_chat") return `チャット「${name}」は本体へ移しましたが、会話を引き継げませんでした: ${reason}`;
  if (kind === "archive") return `チャット「${name}」をアーカイブできませんでした: ${reason}`;
  if (kind === "trash_chat") return `チャット「${name}」を削除できませんでした: ${reason}`;
  return `「${name}」に移せませんでした: ${reason}`;
}

/** 消したワークツリーとブランチ・アーカイブか削除したチャットの行（なければ空） */
export const removedLines = (removed: ClosingResult["removed"]): string[] =>
  removed.length === 0 ? [] : [`消しました: ${removed.map((r) => (r.kind === "branch" ? `ブランチ ${r.name}` : r.branch_deleted ? `${r.name}（ブランチも）` : r.name)).join("・")}`];
export const cleanedChatsLines = ({ archived, trashed = 0 }: Pick<ClosingResult, "archived" | "trashed">): string[] => [
  ...(archived > 0 ? [`チャットを ${archived} 件アーカイブしました`] : []),
  ...(trashed > 0 ? [`チャットを ${trashed} 件削除しました`] : []),
];

/** 前回の結果の文（failed = できなかったことの行・kept = 残したチャットの行・done = 済んだことの行） */
export function closingResultLines(result: ClosingResult): { failed: string[]; kept: string[]; done: string[] } {
  const { removed, remotes_started, dropped } = result;
  return {
    failed: result.failures.map(closingFailureLine),
    kept: keptChatsLines(result.kept_chats),
    done: [
      ...removedLines(removed),
      ...(remotes_started.length > 0 ? [`GitHub 側のブランチは、裏で消しています: ${remotes_started.join("・")}`] : []),
      ...cleanedChatsLines(result),
      // 削除したチャットの指示は一緒にゴミ箱へ入るので、残っているとは言わない
      ...(dropped > 0 ? [`${dropped} 件の再開を取り消しました${result.trashed ? "" : "（指示は、止めた送信待ちに残っています）"}`] : []),
    ],
  };
}
