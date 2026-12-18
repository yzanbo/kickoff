// タスクの頼み方（1 件の画面の［調べる］［実行する］［続ける］［レビューを頼む］［レビュー指摘を直す］で送る文のテンプレート）。プロジェクトの ⚙ の「タスクの頼み方」で変えられ、
// 送る前に差し込み（{番号}・{名前}・{フォルダ}）を入れ替える。コア（変えていないものに既定を重ねて返す）と画面（欄・送る文）で同じに読む
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import { taskFolderPath } from "./names";

/**
 * 頼み方の種類（状態ごとのボタン。仕様作成は調べる・実装待ちは実行する・実装中は続ける・実装後レビュー待ちと実装後レビュー修正済みはレビューを頼む・
 * 実装後レビュー修正中はレビュー指摘を直す）
 */
export const TASK_PROMPT_KINDS = ["research", "execute", "continue", "review", "review_fix"] as const;
export type TaskPromptKind = (typeof TASK_PROMPT_KINDS)[number];
/** ボタンの名前・⚙ の欄の名前 */
export const TASK_PROMPT_KIND_LABELS: Record<TaskPromptKind, string> = {
  research: "調べる",
  execute: "実行する",
  continue: "続ける",
  review: "レビューを頼む",
  review_fix: "レビュー指摘を直す",
};

export const isTaskPromptKind = (value: string): value is TaskPromptKind => (TASK_PROMPT_KINDS as readonly string[]).includes(value);

/**
 * その状態のボタンの頼み方（頼まない状態は null）。実装後レビュー中はレビューの頼み方で続ける・新しいチャットでやり直す
 * （レビューの頼み方は、途中まで書いたレビューのファイルがあれば続きから書く文にしてある）。
 * 仕様レビュー・仕様修正・ステップ作成の状態にはまだボタンがない
 */
export function promptKindOf(state: TaskState): TaskPromptKind | null {
  switch (state) {
    case "spec_writing":
      return "research";
    case "impl_waiting":
      return "execute";
    case "implementing":
      return "continue";
    case "impl_review_waiting":
    case "impl_reviewing":
    case "impl_review_fixed":
      return "review";
    case "impl_review_fixing":
      return "review_fix";
    case "spec_reviewing":
    case "spec_review_checking":
    case "spec_review_fixing":
    case "spec_review_fixed":
    case "impl_step_writing":
    case "impl_review_checking":
    case "impl_review_fix_step_writing":
    case "done":
    case "cancelled":
      return null;
  }
}

/** その状態のボタンの名前（実装後レビュー中・実装後レビュー修正中は、それぞれの頼み方で「続ける」。頼まない状態は null） */
export function promptButtonLabel(state: TaskState): string | null {
  const kind = promptKindOf(state);
  if (kind === null) return null;
  return state === "impl_reviewing" || state === "impl_review_fixing" ? TASK_PROMPT_KIND_LABELS.continue : TASK_PROMPT_KIND_LABELS[kind];
}

/** 頼み方の 1 つ（custom = 既定から変えた。変えていなければ text は既定の文） */
export interface TaskPrompt {
  kind: TaskPromptKind;
  text: string;
  custom: boolean;
}

/** 頼み方を変える（null・空白だけなら既定に戻す） */
export interface TaskPromptBody {
  text: string | null;
}

/** 差し込みの説明（⚙ の欄の下に並べる。入れ替えるのは送るとき） */
export const TASK_PROMPT_PLACEHOLDERS: readonly { key: string; meaning: string }[] = [
  { key: "{番号}", meaning: "タスクの番号（0063 の形）" },
  { key: "{名前}", meaning: "タスクの名前" },
  { key: "{フォルダ}", meaning: "タスクのフォルダの、ノートのフォルダからの場所（タスク/0063_名前）" },
];

/**
 * 既定の文（続きを頼むときに実際に送った指示の形: 仕様の場所・進め方・コミットの仕方・push は聞く）。
 * ステップのツール（edit_task・propose_task・check_step）の名前は AI のツールと同じ
 */
export const DEFAULT_TASK_PROMPTS: Record<TaskPromptKind, string> = {
  research:
    "ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」を調べてください。フォルダの .md と参考資料を読み、分かったことと決めることを .md に書き足します。やることはステップの下書きにして（edit_task の add_step）、レビューを終えたあとなら、いちばん新しいレビューのファイル（「仕様レビュー.md」「実装後レビュー.md」「実装後レビュー 2.md」…の番号の大きいもの）の指摘をもとにステップを書きます。まとまったら実装待ちにする確かめ（propose_task の confirm_steps）を出してください。コードはまだ変えません。",
  execute:
    "ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」を実行してください。仕様はフォルダの .md、やることはタスクのステップです。ステップの順に進め、1 つ終えるたびに check_step でチェックを入れます。区切りごとに日本語の「種類: 内容」でコミットし、フックは飛ばしません。進みはフォルダの .md の更新記録に書きます。画面は開発版で確かめ、終わったら止めます。push と PR は聞いてから行います。",
  continue:
    "ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の続きを進めてください。まずステップのチェックとフォルダの .md の更新記録で済んだところを確かめ、残りのステップを順に進めます。1 つ終えるたびに check_step でチェックを入れます。区切りごとに日本語の「種類: 内容」でコミットし、フックは飛ばしません。進みは .md の更新記録に書きます。画面は開発版で確かめ、終わったら止めます。push と PR は聞いてから行います。",
  review:
    "ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」をレビューしてください。仕様はフォルダの .md、やったことはタスクのステップと変更・コミットです。コードは直さずに見て、見つけたことをまとめるだけにします。始めに、このタスクで見る観点を書き（edit_task の write_viewpoints。part でコードと仕様に分け、チェックのない観点は書き直します）、1 つ見たら check_step の viewpoint_id でチェックを入れます。見つけた問題は edit_task の add_finding でレビュー指摘として登録します（再レビューで修正済みの指摘に同じ問題が残っていれば edit_task の update_finding で未対応に戻します）。必要に応じて「実装後レビュー.md」（2 回目以降は「実装後レビュー 2.md」…と回の番号）にもまとめ、要点はチャットにも答えます。終えたら edit_task の state で実装後レビュー確認（impl_review_checking）にします。",
  review_fix:
    "ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の、今回修正対象として選ばれたレビュー指摘を直してください。確定済みの実装ステップは変えず、選んだ指摘だけを直します。1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにします。区切りごとに日本語の「種類: 内容」でコミットし、フックは飛ばしません。選んだ指摘の対応を全部終えたら、edit_task の state で実装後レビュー修正済み（impl_review_fixed）にしてください。push と PR は聞いてから行います。",
};

/** 保存した文（種類ごと。変えていない種類はない）に既定を重ねたもの（並びは TASK_PROMPT_KINDS） */
export function taskPromptsOf(saved: ReadonlyMap<TaskPromptKind, string>): TaskPrompt[] {
  return TASK_PROMPT_KINDS.map((kind) => {
    const text = saved.get(kind);
    return text === undefined ? { kind, text: DEFAULT_TASK_PROMPTS[kind], custom: false } : { kind, text, custom: true };
  });
}

/** 差し込みに入れるタスク（folder はタスクの置き場の中のフォルダの名前） */
export interface TaskPromptValues {
  number: number;
  name: string;
  folder: string;
}

/** テンプレートの差し込みを入れ替えた、送る文（知らない {…} はそのまま残す） */
export function renderTaskPrompt(template: string, task: TaskPromptValues): string {
  const values: Record<string, string> = { 番号: formatTaskNumber(task.number), 名前: task.name, フォルダ: taskFolderPath(task.folder) };
  // 入れる値の $ を置き換えの記号として読まないよう、関数で返す
  return template.replace(/\{(番号|名前|フォルダ)\}/g, (_, key: string) => values[key] ?? "");
}
