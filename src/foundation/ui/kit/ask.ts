// アプリ全体で使う確認・入力・選ぶダイアログの頼み（OS 標準の confirm / prompt の代わり。描くのは App と別ウィンドウに 1 つずつの AskHost）。
// 見た目をアプリにそろえ（Electron では prompt が使えない）、ボタンは「キャンセル」と操作の名前（取り消せない操作は赤）。
// 最初はキャンセルを選んだ状態にし、Enter で誤って実行しない（Esc・外側でも閉じる）。開いている間に来た依頼は順番に待つ
import { errorMessage } from "@shared/foundation/errors";
import type { PromptAssistOptions } from "./PromptAssist";
import type { SelectOption } from "./SelectOptions";

/** ダイアログに添えるチェック（initial は初めの状態。help はチェックの状態ごとの説明） */
export interface AskCheck {
  label: string;
  initial?: boolean;
  help?: (checked: boolean) => string;
}

/** ダイアログで 1 つ選んでもらう一覧（initial は初めに選んでおく value。separator はその項目の前に区切りの線を引く） */
export interface AskSelect {
  label: string;
  options: SelectOption[];
  initial: string;
  /** 選んでいるものに合わせた実行のボタンの名前（確認だけ。「Safari で開く」など。省けば confirmLabel のまま） */
  confirmLabelOf?: (value: string) => string;
  /** 入力した文字（前後の空白は除く）に合わせた、一覧の様子（入力のダイアログだけ。省けばいつも選べる） */
  stateFor?: (input: string) => AskSelectState;
}

/** 入力に添えた一覧の様子: disabled = 選ばせない（選んだものは使わない）、note = 下に出す説明、blocked = この入力では決められない（決めるボタンも押せない） */
export interface AskSelectState {
  disabled: boolean;
  note: string | null;
  blocked: boolean;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** 実行するボタンの名前（既定は「OK」。削除なら「削除」） */
  confirmLabel?: string;
  /** 取り消せない操作（赤いボタンにする） */
  danger?: boolean;
  /** キャンセルを出さない（お知らせ） */
  hideCancel?: boolean;
  /** 実行のときに一緒に選んでもらうチェック（上から順に出す） */
  checks?: AskCheck[];
  /** 実行のときに一緒に 1 つ選んでもらう一覧（本文の下・チェックの上に出す） */
  select?: AskSelect;
  /** 中断されたら確認ダイアログを閉じてキャンセル扱いにする */
  signal?: AbortSignal;
}

export interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  initial?: string;
  placeholder?: string;
  /** 1 行の欄に打てる長さ（既定 200。チャットの名前など、保存する所に上限があるもの） */
  maxLength?: number;
  /** 1 行の欄のすぐ左に添える文（チャットのタスクの番号など。入力には含めず、直せない） */
  prefix?: string;
  confirmLabel?: string;
  /** 入力欄の上に、文から入力の案を作ってもらう欄を添える（あればその文の欄にピントを置く） */
  assist?: PromptAssistOptions;
  /** 入力と一緒に選んでもらうチェック（入力欄の下に出す） */
  checks?: AskCheck[];
  /** 空のままでも決められる（空なら "" を返す。退避のメッセージなど、省ける入力） */
  optional?: boolean;
  /** 何行も書ける欄にする（書いた分だけ伸びる。Enter で決め、Shift+Enter で改行。AI への追加の指示など） */
  multiline?: boolean;
  /** 入力と一緒に 1 つ選んでもらう一覧（入力欄の下に出す） */
  select?: AskSelect;
  /** 中断されたらダイアログを閉じてキャンセル扱いにする */
  signal?: AbortSignal;
}

export interface ChooseOptions<T extends string> {
  title: string;
  message?: string;
  /** キャンセルのほかに並べる選択肢（左から順に。primary はいちばんおすすめのもの、danger は取り消せない操作（赤）、disabled はいま選べないもの（理由は message に書く）） */
  choices: { value: T; label: string; primary?: boolean; danger?: boolean; disabled?: boolean }[];
  /** 「次からはこれにする」のチェックの文（あれば出す） */
  remember?: string;
  /** 選ぶときに一緒に決めてもらうチェック（上から順に出す） */
  checks?: AskCheck[];
  /** 中断されたら確認ダイアログを閉じてキャンセル扱いにする */
  signal?: AbortSignal;
}

/** AskHost に渡す依頼（checked はチェックの状態。checks の順） */
export type AskRequest =
  | ({ kind: "confirm"; resolve: (ok: boolean, checked: boolean[], selected: string) => void } & ConfirmOptions)
  | ({ kind: "prompt"; resolve: (value: string | null, checked: boolean[], selected: string) => void } & PromptOptions)
  | ({ kind: "choice"; resolve: (value: string | null, remember: boolean, checked: boolean[]) => void } & ChooseOptions<string>);

let show: ((req: AskRequest) => void) | undefined;
/** AskHost が置かれるのを待っている whenAskHost */
const waiting: (() => void)[] = [];

/** AskHost が置かれた・外れた（undefined） */
export function setAskHost(next: ((req: AskRequest) => void) | undefined): void {
  show = next;
  if (next) for (const resolve of waiting.splice(0)) resolve();
}

/** AskHost が置かれたら解ける（置かれる前に頼んだダイアログは出ずにキャンセル扱いになるので、起動してすぐ出すお知らせはこれを待つ） */
export function whenAskHost(): Promise<void> {
  return show ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve));
}

/** 確認のダイアログ。実行を選べばチェックの状態（checks の順）と一覧で選んだ value（一覧がなければ ""）、キャンセルなら null */
export function confirm(options: ConfirmOptions): Promise<{ checked: boolean[]; selected: string } | null> {
  return new Promise((resolve) => {
    if (!show || options.signal?.aborted) return resolve(null);
    show({ kind: "confirm", resolve: (ok, checked, selected) => resolve(ok ? { checked, selected } : null), ...options });
  });
}

/** 入力のダイアログ。決定すれば入力した文字（前後の空白は除く）・チェックの状態・一覧で選んだ value、キャンセルなら null */
export function prompt(options: PromptOptions): Promise<{ value: string; checked: boolean[]; selected: string } | null> {
  return new Promise((resolve) => {
    if (!show || options.signal?.aborted) return resolve(null);
    show({ kind: "prompt", resolve: (value, checked, selected) => resolve(value === null ? null : { value, checked, selected }), ...options });
  });
}

/** いくつかの選択肢から選ぶダイアログ（「このまま送る / 新しいワークツリーで始める」など）。選んだもの・チェックの状態・「次からはこれにする」、キャンセルなら null */
export function choose<T extends string>(options: ChooseOptions<T>): Promise<{ value: T; checked: boolean[]; remember: boolean } | null> {
  return new Promise((resolve) => {
    if (!show || options.signal?.aborted) return resolve(null);
    show({ kind: "choice", resolve: (value, remember, checked) => resolve(value === null ? null : { value: value as T, checked, remember }), ...options });
  });
}

/** お知らせのダイアログ（エラーなど。ボタンは OK だけ） */
export function alert(title: string, message?: string): Promise<void> {
  return confirm({ title, message, hideCancel: true }).then(() => undefined);
}

/** 失敗をお知らせのダイアログで知らせる（操作の catch に渡す） */
export const reportFailure = (title: string) => (e: unknown) => alert(title, errorMessage(e));

/** できたかを返す操作を走らせ、失敗したらお知らせのダイアログを出して false にする（投げないので、呼ぶ側が受け忘れて、押しても何も出ないまま終わることがない） */
export async function okOrReport(title: string, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run();
  } catch (e) {
    void reportFailure(title)(e);
    return false;
  }
}

/** まとめて送るときの知らせ方（title は件数の後ろの見出し「〜できませんでした」・nameOf は行の頭の名前・skipped は送る前に断ったものの行） */
export interface SendEachReport<T> {
  title: string;
  nameOf: (item: T) => string;
  skipped?: readonly string[];
}

/**
 * 1 件ずつ送り、断られたもの（送る前に断ったものも）を最後にまとめて知らせる（途中で断られても残りは続ける。並べるのは 5 件まで）。
 * 送れたものを返す（空なら 1 件もできていない。呼ぶ側は、できたこととして続きに進まない）
 */
export async function sendEach<T>(items: readonly T[], { title, nameOf, skipped = [] }: SendEachReport<T>, send: (item: T) => Promise<unknown>): Promise<T[]> {
  const sent: T[] = [];
  const failures = [...skipped];
  for (const item of items) {
    try {
      await send(item);
      sent.push(item);
    } catch (e) {
      failures.push(`${nameOf(item)}: ${errorMessage(e)}`);
    }
  }
  if (failures.length > 0) await alert(`${failures.length} 件は${title}`, failures.slice(0, 5).join("\n"));
  return sent;
}
