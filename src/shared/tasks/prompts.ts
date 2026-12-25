// タスクの頼み方（1 件の画面の頼むボタンで送る文のテンプレート。どのボタンがどの頼み方で送るかは startButtons.ts）。プロジェクトの ⚙ の「タスクの頼み方」で変えられ、
// 送る前に差し込み（{番号}・{名前}・{フォルダ}）を入れ替える。コア（変えていないものに既定を重ねて返す）と画面（欄・送る文）で同じに読む
import { formatTaskNumber, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { nextStateOf, taskStateRef } from "./flow";
import { LEGACY_TASK_STATES } from "./legacyStates";
import { taskFolderPath } from "./names";
import { DESIGN_FINISHED_CHECK, DESIGN_RULES, FIX_WITH_DESIGN, FOLLOW_DESIGN, IMPL_REVIEW_FOCUS, REVIEW_WITH_DESIGN, reviewFileRule, SPEC_FILES } from "./promptRules";
import { OLD_DESIGN_DIR, OLD_DESIGN_FILES, OLD_REVIEW_DIRS, OLD_REVIEW_HEADS } from "./oldNames";
import { REVIEW_SIDES } from "./reviews";
import { TASK_EDIT_KINDS } from "./tools";

/**
 * 頼み方の種類（並びは ⚙ の欄の順）。名前が同じボタンは、どの状態でも同じ頼み方で送る（［再レビュー］は仕様レビュー開始の文）。
 * AI が作業する状態の［続ける］は、その作業を始めたときの文で送る（実装中・実装後レビュー修正中は「続ける」。ステップを書くところから始める文を送ると、
 * AI がステップを書き直し始めてしまうため）
 */
export const TASK_PROMPT_KINDS = ["spec_review", "spec_fix", "design", "execute", "continue", "review", "review_fix"] as const;
export type TaskPromptKind = (typeof TASK_PROMPT_KINDS)[number];
/** 頼み方の名前（⚙ の欄の名前と、その頼み方で始めるボタンの名前） */
export const TASK_PROMPT_KIND_LABELS: Record<TaskPromptKind, string> = {
  spec_review: "仕様レビュー開始",
  spec_fix: "仕様修正開始",
  design: "設計を頼む",
  execute: "実行する",
  continue: "続ける",
  review: "実装後レビューを頼む",
  review_fix: "実装後レビュー指摘を直す",
};

export const isTaskPromptKind = (value: string): value is TaskPromptKind => (TASK_PROMPT_KINDS as readonly string[]).includes(value);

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
  { key: "{フォルダ}", meaning: "タスクのフォルダの、ノートのフォルダからの場所（_tasks/0063_名前）" },
];

/** 実装の作業の進め方（実行する・続ける・実装後レビュー指摘を直すで同じ） */
const WORK_RULES =
  "区切りごとに日本語の「種類: 内容」でコミットし、フックは飛ばしません。進みは仕様書の更新記録に書きます。画面は開発版で確かめ、終わったら止めます。push と PR は聞いてから行います。";

/** 指摘のチップの選び方（仕様レビュー開始・実装後レビューを頼むで同じ） */
const CHIP_RULES =
  "人の判断が要らないものは「AI に任せてよい」（needs_human を省く）にし、人に決めてほしいものは「人の判断が要る」（needs_human: true と、問い question・選択肢 options）にします。";

/** ☑ の付いた「人の判断が要る」指摘の扱い（仕様修正開始・続ける・実装後レビュー指摘を直すで同じ。聞かずに直さないため） */
const ASK_RULES =
  "☑ の付いた「人の判断が要る」指摘に答えがなければ、直す前にチャットで聞き、edit_task の answer_finding で答えを書いてから、その答えに従って直します。";

/** 完了条件の付け方（ステップを書く実行する・実装後レビュー指摘を直すで同じ） */
const GOAL_RULES = "edit_task の add_step。完了条件の行は goal: true を付けて足すか、set_goal で印を付けます";

/**
 * 作業を終えたときに移す先の名前と id（次の状態の表から引く。文に写すと、流れを変えたときに古い移す先が残るため）。次のない状態は空で、
 * 頼み方ごとに文の中の移す先がボタンの移す先の次の状態と合うかを prompts.test.ts で確かめる
 */
const nextRef = (state: TaskState): string => {
  const next = nextStateOf(state);
  return next === null ? "" : taskStateRef(next);
};
const L = TASK_STATE_LABELS;

/**
 * 既定の文（どれもタスクの場所と、途中まで済んでいれば続きからと書く。新しいチャットでやり直しても、AI が何をすればよいか分かるように）。
 * ツールの名前と引数（edit_task・check_step）は AI のツールと同じ。ボタンで移すので、文はボタンで移したあとの状態から書く（どの状態から書くかは
 * startButtons.ts の移す先・［続ける］の状態と同じで、prompts.test.ts で照らす）
 */
export const DEFAULT_TASK_PROMPTS: Record<TaskPromptKind, string> = {
  spec_review: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の仕様をレビューしてください。${SPEC_FILES}と参考資料を読んで点検し、コードも仕様書も直さずに、見つけたことをまとめるだけにします。${REVIEW_WITH_DESIGN}途中まで済んでいれば、観点のチェックと登録した指摘で済んだところを確かめ、続きから進めます。始めに、このタスクで見る観点を書き（edit_task の write_viewpoints。チェックのない観点だけが書き直ります）、1 つ見たら check_step の viewpoint_id でチェックを入れます。見つけた問題は edit_task の add_finding でレビュー指摘として登録します。${CHIP_RULES}必要に応じて${reviewFileRule("spec")}にもまとめ、要点はチャットにも答えます。終えたら、指摘が 0 件でも edit_task の state で${nextRef("spec_reviewing")}にしてください。`,
  spec_fix: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の、☑ の付いた仕様側のレビュー指摘を直してください。直すのは${SPEC_FILES}で、コードは変えません。${FIX_WITH_DESIGN}途中まで済んでいれば、修正済みにした指摘で済んだところを確かめ、続きから進めます。${ASK_RULES}1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにします。☑ の付いた指摘を全部直したら、edit_task の state で${nextRef("spec_review_fixing")}にしてください。`,
  design: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」を設計してください。\n\n${DESIGN_RULES}\n\n終えたら、edit_task の state で${nextRef("design_writing")}にしてください。`,
  execute: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」を実行してください。仕様は${SPEC_FILES}です。${FOLLOW_DESIGN}${DESIGN_FINISHED_CHECK}タスクはいま${L.impl_step_writing}なので、まず仕様書をもとに、いまのリスト（「実装 N」）にステップを書きます（${GOAL_RULES}）。途中まで済んでいれば、ステップのチェックと仕様書の更新記録で済んだところを確かめ、続きから進めます。ステップを書けたら edit_task の state で${nextRef("impl_step_writing")}にして、ステップの順に進め、1 つ終えるたびに check_step でチェックを入れます。${WORK_RULES}全部終えたら edit_task の state で${nextRef("implementing")}にしてください。`,
  continue: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の続きを進めてください。仕様は${SPEC_FILES}、やることはタスクのいまのリストのステップです。${FOLLOW_DESIGN}途中まで済んでいれば、いまのリストのステップのチェックと仕様書の更新記録で済んだところを確かめ、残りのステップを順に進めます。1 つ終えるたびに check_step でチェックを入れます。${WORK_RULES}${L.implementing}なら、全部終えたら edit_task の state で${nextRef("implementing")}にします。${L.impl_review_fixing}なら、ステップの順に ☑ の付いた指摘を直します。${ASK_RULES}1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにし、ステップと ☑ の付いた指摘が全部済んだら${nextRef("impl_review_fixing")}にしてください。`,
  review: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の実装後レビューをしてください。仕様は${SPEC_FILES}、やったことはタスクのステップと変更・コミットです。コードも仕様書も直さずに見て、見つけたことをまとめるだけにします。途中まで済んでいれば、観点のチェックと登録した指摘で済んだところを確かめ、続きから進めます。始めに、このタスクで見る観点を書き（edit_task の write_viewpoints。part でコードと仕様に分け、チェックのない観点だけが書き直ります）、1 つ見たら check_step の viewpoint_id でチェックを入れます。見つけた問題は edit_task の add_finding でレビュー指摘として登録し、part でコードか仕様かを分けます。${IMPL_REVIEW_FOCUS}${CHIP_RULES}修正済みや見送りの指摘に同じ問題が残っていれば、edit_task の update_finding で未対応に戻します（見送りの指摘は「人の判断が要る」にし、前に直さないと決めたことに触れた問いと選択肢を添えます）。必要に応じて${reviewFileRule("impl")}にもまとめ、要点はチャットにも答えます。終えたら、指摘が 0 件でも edit_task の state で${nextRef("impl_reviewing")}にしてください。`,
  review_fix: `ノートフォルダの「{フォルダ}」にあるタスク {番号}「{名前}」の、☑ の付いたレビュー指摘（仕様・コードの両方の側）を直してください。仕様は${SPEC_FILES}です。${FOLLOW_DESIGN}タスクはいま${L.impl_review_fix_step_writing}なので、まず ☑ の付いた指摘をもとに、いまのリスト（「修正 N」）に直すステップを書きます（${GOAL_RULES}）。途中まで済んでいれば、ステップのチェックと修正済みにした指摘で済んだところを確かめ、続きから進めます。ステップを書けたら edit_task の state で${nextRef("impl_review_fix_step_writing")}にして、ステップの順に直し、1 つ終えるたびに check_step でチェックを入れます。${ASK_RULES}1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにします。${WORK_RULES}ステップと ☑ の付いた指摘が全部済んだら、edit_task の state で${nextRef("impl_review_fixing")}にしてください。`,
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

/**
 * 設計書とレビューのファイルの前の名前（いまの名前ではないので、この名前で書いても画面は探さない）。前のフォルダの中（「設計/設計.md」）と、フォルダのすぐ下（「設計.md」）の両方。
 * / のすぐ後ろ（ほかのファイルを指す「docs/設計.md」）と、ほかの言葉に続くもの（「基本設計.md」）は拾わない。タスクのフォルダを指す「{フォルダ}/設計.md」は拾う
 */
export const OLD_FILE_NAMES = (() => {
  const round = "(?:N|\\d+)";
  const inDirs = [`${OLD_DESIGN_DIR}/${OLD_DESIGN_FILES[0].slice(0, -3)}`, ...REVIEW_SIDES.map((side) => `${OLD_REVIEW_DIRS[side]}/${OLD_REVIEW_DIRS[side]} ${round} 回目`)];
  const inRoot = [...OLD_DESIGN_FILES.map((name) => name.slice(0, -3)), ...REVIEW_SIDES.flatMap((side) => OLD_REVIEW_HEADS[side].map((head) => `${head}(?: ${round})?`))];
  return `(?:(?<=\\{フォルダ\\}/)|(?<![/\\p{Script=Han}\\p{Script=Katakana}ーA-Za-z0-9_-]))(?:${[...inDirs, ...inRoot].join("|")})\\.md`;
})();
/** 「edit_task の 〇〇」（1 つ目の括弧）・ステップのリストの前の名前「直し N」・英数字と _ の言葉 */
const EDIT_KIND = "edit_task\\s*の\\s*([A-Za-z0-9_]+)";
const OLD_LIST_NAME = "(?<![見りしきけみ手を])直し[ \\u3000](?:N(?![A-Za-z0-9_])|\\d+(?![\\d件回つ]| [件回つ]))";
const PROMPT_WORDS = new RegExp(`${EDIT_KIND}|(${OLD_FILE_NAMES}|${OLD_LIST_NAME})|[A-Za-z0-9_]+`, "gu");

/**
 * 頼み方の文にある、いまの Kickoff にない言葉（前の状態の id・「edit_task の 〇〇」の知らない種類・ステップのリストの前の名前・設計書とレビューのファイルの前の名前。
 * 文に出た順・重なりなし）。保存した文は移行で書き換えないので、前の Kickoff で直した文が古い指示のまま送られないよう、⚙ の欄と頼むボタンのポップオーバーで知らせる。
 * 言葉は英数字と _ の切れ目で切り出す（impl_reviewing の中の reviewing を拾わないため）。ステップのリストの前の名前「直し N」も拾う
 * （「見直し 2 回」「手直し 2 件」のような、ほかの言葉に続く「直し」と数えた数は拾わない）
 */
export function stalePromptWordsOf(text: string): string[] {
  const words = new Set<string>();
  const legacy: readonly string[] = LEGACY_TASK_STATES;
  const kinds: readonly string[] = TASK_EDIT_KINDS;
  for (const m of text.matchAll(PROMPT_WORDS)) {
    const [, kind, oldName] = m;
    if (oldName !== undefined) words.add(oldName);
    else if (kind !== undefined) {
      if (!kinds.includes(kind)) words.add(kind);
    } else if (legacy.includes(m[0])) words.add(m[0]);
  }
  return [...words];
}
