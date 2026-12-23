// 片付けの選び（チャットのアーカイブ・ワークツリーとブランチごとの残す/消す）の計算: 選択肢・注意・押せない理由・もう一度確かめるか・送る形・結果の文。
// 部品は ClosingFields.tsx、選びを持って送るのは useClosing.ts。何が残っているか（計画）はコアの tasks/core/closing/plan.ts
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { ARCHIVED_EXPIRY_NOTE } from "@shared/chat/expiry";
import { pinnedIncludedNote } from "@shared/chat/family";
import { closingKey, worktreeNameOf, type BranchDrift, type ClosingBody, type ClosingItem, type ClosingPick, type ClosingPlan, type ClosingResult, type OtherTask, type WorktreeItem } from "@shared/tasks/closing";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { countOrZero, losesCommits, lossUnknown } from "@shared/worktrees/loss";
import { closeTerminalsCheck, composeDownCheck, dropConnectionsCheck, lossNotes, type RemovalCheck } from "@shared/worktrees/removal";

/** どうするか（folder = ワークツリーだけ・both = ブランチも。ワークツリーのないブランチは keep と both だけ、ブランチから外れたワークツリーは both がない） */
export type ClosingChoice = "keep" | "folder" | "both";

/** 一緒に消せるもの（送る形の項目の名前） */
export type ExtraKey = "down_volumes" | "drop_db_connections" | "close_terminals";

/** 1 つの選び（folder = 選んだときのフォルダの様子。ワークツリーでなければ null。extras は触ったものだけを持つ。はじめはどれも入っている） */
interface ItemSelection {
  choice: ClosingChoice;
  folder: WorktreeItem["folder"] | null;
  extras: Partial<Record<ExtraKey, boolean>>;
}

/** 選び（items は closingKey ごと。計画を取り直しても、同じものの選びは残る） */
export interface ClosingSelection {
  archive: boolean;
  items: Readonly<Record<string, ItemSelection>>;
}

export const NO_SELECTION: ClosingSelection = { archive: false, items: {} };

const folderIn = (item: ClosingItem) => (item.kind === "worktree" ? item.folder : null);
const selectionOf = (s: ClosingSelection, item: ClosingItem): ItemSelection => s.items[closingKey(item)] ?? { choice: "keep", folder: folderIn(item), extras: {} };

/**
 * いまの選択肢で読んだ選び。選んだあとでブランチから外れると「ブランチも消す」は選択肢からなくなるので、「残す」と読む
 * （どれにも印のない見た目のまま消さないため。見た目・送る形・押せない理由は、どれもこれで読む）。フォルダの様子が変わったときも「残す」と読む
 * （「記録だけ片付ける」を選んだあとでフォルダが戻ると、同じ選びがフォルダごと消すことになるため）
 */
const effectiveOf = (s: ClosingSelection, item: ClosingItem): ItemSelection => {
  const selected = selectionOf(s, item);
  return selected.folder === folderIn(item) && choicesOf(item).some(([value]) => value === selected.choice) ? selected : { ...selected, choice: "keep" };
};

const withItem = (s: ClosingSelection, item: ClosingItem, patch: Partial<ItemSelection>): ClosingSelection => ({ ...s, items: { ...s.items, [closingKey(item)]: { ...selectionOf(s, item), ...patch } } });

export const withChoice = (s: ClosingSelection, item: ClosingItem, choice: ClosingChoice): ClosingSelection => withItem(s, item, { choice, folder: folderIn(item) });

export const withExtra = (s: ClosingSelection, item: ClosingItem, key: ExtraKey, on: boolean): ClosingSelection => withItem(s, item, { extras: { ...selectionOf(s, item).extras, [key]: on } });

/** 1 つの欄 */
export interface ClosingItemView {
  title: string;
  /** 見出しに添える場所（なければ null） */
  path: string | null;
  choice: ClosingChoice;
  options: { value: ClosingChoice; label: string; disabled: boolean }[];
  /** 選ぶ前から添えること（どういうものが残っているか・消すほうを選べない理由） */
  about: string[];
  /** 消すほうを選んだときの注意（残すなら空） */
  notes: string[];
  /** 一緒に消せるもののチェック（文は消す確認のダイアログと同じ。残すなら空） */
  extras: { key: ExtraKey; label: string; help: string; checked: boolean }[];
}

const nameOf = (item: ClosingItem): string => (item.kind === "worktree" ? worktreeNameOf(item) : item.branch);

/** 消すほうを選べない理由 */
function lockedReasonOf(item: ClosingItem): string | null {
  if (item.kind === "branch") return null;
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
function aboutOf(item: ClosingItem): string[] {
  const { also_in } = item;
  const lines = [
    item.kind === "branch" && "このタスクで使ったブランチが、手元に残っています",
    item.kind === "worktree" && item.used_before && "このタスクで使っていました",
    item.kind === "worktree" && item.folder === "missing" && item.missing_volume === null && "フォルダが見つかりません。別の場所へ移しただけなら、片付けずに「git worktree repair 移した先」で直せます",
    item.kind === "worktree" && item.folder === "replaced" && "この場所には、別のフォルダがあります。片付けるのは Git の記録とブランチだけで、いまあるフォルダには触りません",
    DRIFT_NOTES[item.drift],
    also_in.length > 0 && `ほかのタスク（${also_in.map(taskText).join("・")}）でも使っています`,
    lockedReasonOf(item),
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
  if (item.kind === "branch") return BRANCH_CHOICES;
  if (item.folder !== "present") return RECORD_CHOICES.filter(([value]) => value !== "both" || item.branch !== null);
  return item.branch === null ? DETACHED_CHOICES : FOLDER_CHOICES;
}

/** 消すほうを選んだときの注意 */
const notesOf = (item: ClosingItem, choice: ClosingChoice): string[] => [
  ...lossNotes(item.loss, { deleteBranch: choice === "both" }),
  ...(choice === "both" && (item.kind === "branch" || item.folder !== "present") ? [`ブランチはゴミ箱に入りますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`] : []),
  ...(item.kind === "worktree" ? othersNotes(item.others) : []),
];

export function closingItemView(item: ClosingItem, selection: ClosingSelection): ClosingItemView {
  const { choice, extras } = effectiveOf(selection, item);
  const locked = lockedReasonOf(item) !== null;
  return {
    title: `${item.kind === "worktree" ? "ワークツリー" : "ブランチ"}「${nameOf(item)}」`,
    path: item.kind === "worktree" ? item.path : null,
    choice,
    options: choicesOf(item).map(([value, label]) => ({ value, label, disabled: value !== "keep" && locked })),
    about: aboutOf(item),
    notes: choice === "keep" ? [] : notesOf(item, choice),
    extras:
      choice === "keep" || item.kind === "branch"
        ? []
        : extraChecksOf(item).flatMap(([key, check]) => {
            if (check === null) return [];
            const checked = extras[key] ?? check.initial;
            return [{ key, label: check.label, help: check.help(checked), checked }];
          }),
  };
}

/** 消すほうを選んだもの */
const removingOf = (plan: ClosingPlan, s: ClosingSelection): { item: ClosingItem; selected: ItemSelection }[] =>
  plan.items.flatMap((item) => {
    const selected = effectiveOf(s, item);
    return selected.choice === "keep" ? [] : [{ item, selected }];
  });

/**
 * 計画を取り直すときに渡す、消すと選んだブランチ（名前の順）。同じコミットを指すブランチを 2 つ消すと、互いに「相手に残る」と数えてしまうため。
 * 残っているものが 1 つなら、自分のブランチはいつも除いて数えているので渡さない
 */
export const deletingBranchesOf = (plan: ClosingPlan | undefined, s: ClosingSelection): string[] =>
  plan === undefined || plan.items.length < 2 ? [] : removingOf(plan, s).flatMap(({ item, selected }) => (selected.choice === "both" && item.branch !== null ? [item.branch] : [])).sort();

/** 計画に出ているワークツリーに、使うチャットが加わった・離れたか（chat = 知らせの来たチャットのいまの様子） */
export const changesUsers = (plan: ClosingPlan, chat: { id: number; worktree_path: string | null }): boolean =>
  plan.items.some((i) => i.kind === "worktree" && i.users.includes(chat.id) !== (i.path === chat.worktree_path));

/** 計画に出ているワークツリーの「作業中」が、このチャットの作業の始まり・終わりで変わりうるか */
export const changesWorking = (plan: ClosingPlan, chatId: number, busy: boolean): boolean => plan.items.some((i) => i.kind === "worktree" && i.users.includes(chatId) && i.working !== busy);

/** この選びのままでは片付けられない理由（片付けられれば null） */
export function selectionBlockOf(plan: ClosingPlan, s: ClosingSelection): string | null {
  for (const { item, selected } of removingOf(plan, s)) {
    const name = `「${nameOf(item)}」`;
    if (lockedReasonOf(item) !== null) return `${name}はいま消せません。「残す」を選んでください`;
    if (lossUnknown(item.loss, selected.choice === "both") !== null) return `${name}は、失うものを調べられないので消せません。「残す」を選んでください`;
  }
  return null;
}

/** 消す前にもう一度確かめる文（たどれなくなるコミットがあるときだけ。なければ null） */
export function commitsWarningOf(plan: ClosingPlan, s: ClosingSelection): string | null {
  const lines = removingOf(plan, s).flatMap(({ item, selected }) => {
    const count = countOrZero(item.loss.only_here);
    return count > 0 && losesCommits(item.loss, selected.choice === "both") ? [`・${nameOf(item)}: ${count} 件`] : [];
  });
  return lines.length === 0 ? null : [`ほかのどこにもないコミットも一緒に消えます。ゴミ箱に入りますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`, "", ...lines].join("\n");
}

/** 送る形（残すものは送らない。ターミナルは、見せたあとに開いたものも閉じる = 残すとゴミ箱の中で動き続ける） */
export const closingPicksOf = (plan: ClosingPlan, s: ClosingSelection): ClosingPick[] =>
  removingOf(plan, s).map(({ item, selected: { choice, extras } }) =>
    item.kind === "branch"
      ? { kind: "branch", branch: item.branch, seen: item.loss }
      : {
          kind: "worktree",
          path: item.path,
          branch: item.branch,
          folder: item.folder,
          delete_branch: choice === "both",
          seen: item.loss,
          down_volumes: item.extras.compose_names.length > 0 && (extras.down_volumes ?? true),
          drop_db_connections: item.extras.db_connections.length > 0 && (extras.drop_db_connections ?? true),
          close_terminals: item.extras.terminals.length === 0 || (extras.close_terminals ?? true),
        },
  );

/** 「つないだチャットもアーカイブする」の添え書き（アーカイブはコアが作業中のチャットを除いて行う） */
export const archiveHelpOf = ({ chats, pinned }: Pick<ClosingPlan, "chats" | "pinned">): string =>
  `タスクのチャット ${chats} 件（作業中のものはアーカイブしません）。${pinned > 0 ? pinnedIncludedNote(pinned) : ""}${ARCHIVED_EXPIRY_NOTE}`;

/** 再開を待っているチャットの注意（to = 片付けたあとの状態。null = いまのまま） */
export const waitingNoteOf = (waiting: number, to: ClosingBody["to"]): string | null =>
  waiting === 0 ? null : `再開を待っているチャットが ${waiting} 件あります。${to === null ? "片付ける" : `${TASK_STATE_LABELS[to]}にする`}と、再開を取り消します。`;

/** 作業中なのでアーカイブせずに残したチャットの行 */
export const keptChatsLines = (names: readonly string[]): string[] => (names.length === 0 ? [] : [`作業中なので、アーカイブせずに残しました: ${names.join("・")}`]);

/** 前回の結果の文（failed = できなかったことの行・kept = 残したチャットの行・done = 済んだことの行） */
export function closingResultLines(result: ClosingResult): { failed: string[]; kept: string[]; done: string[] } {
  const { removed, dropped, archived } = result;
  return {
    failed: result.failures.map(({ kind, name, reason }) => {
      if (kind === "worktree") return `ワークツリー「${name}」を消せませんでした: ${reason}`;
      if (kind === "branch") return `ブランチ「${name}」を消せませんでした: ${reason}`;
      if (kind === "move_chat") return `チャット「${name}」は本体へ移しましたが、会話を引き継げませんでした: ${reason}`;
      if (kind === "archive") return `チャット「${name}」をアーカイブできませんでした: ${reason}`;
      return `「${name}」に移せませんでした: ${reason}`;
    }),
    kept: keptChatsLines(result.kept_chats),
    done: [
      ...(removed.length > 0 ? [`消しました: ${removed.map((r) => (r.kind === "branch" ? `ブランチ ${r.name}` : r.branch_deleted ? `${r.name}（ブランチも）` : r.name)).join("・")}`] : []),
      ...(archived > 0 ? [`チャットを ${archived} 件アーカイブしました`] : []),
      ...(dropped > 0 ? [`${dropped} 件の再開を取り消しました（指示は、止めた送信待ちに残っています）`] : []),
    ],
  };
}
