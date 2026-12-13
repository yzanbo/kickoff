// メニューバーのメニューに足す会議の録音の行（純粋な関数）。材料はメインが録音のコマンドから直に受けた様子なので、コアが止まっていても経過と停止を出せる
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { clockText, elapsedOf, type RecorderSession } from "./recorderModel";

/** 選んだ行の ID（menubar の部品が行の ID を包んで返す） */
export const RECORDING_MENU_IDS = { stop: "stop", continue: "continue" } as const;

/** 問いの種類ごとの文（録音のコマンドのメニューバーの項目と同じ文） */
const QUESTION_TEXTS: Record<string, string> = {
  idle: "話し声がありません。会議の録音を続けますか？",
  meeting_ended: "会議が終わったようです。止めますか？",
};

/** コアが止まって作り直されないときの文（録音は続き、文字は次にコアが動いたときに追いつく） */
export const TRANSCRIPTION_STOPPED_TEXT = "文字起こしが止まっています（会議の録音は続いています）";

const row = (title: string, opts: { id?: string; detail?: string | null; symbol?: string } = {}): MenubarHelperMenuItem => ({
  kind: "item",
  id: opts.id ?? null,
  title,
  detail: opts.detail ?? null,
  dot: null,
  symbol: opts.symbol ?? null,
  shortcut: null,
  submenu: null,
});

/**
 * 出す行（録音していなければ空）。録っている間は経過と置き場所・答えを待つ問いと「続ける」・「止める」を出し、
 * コアが止まっていれば文字起こしが止まっていることも出す。止めてまとめている間は、そのことだけを出す
 */
export function recordingMenuItems(input: { session: RecorderSession | null; now: number; place: string | null; coreDown: boolean }): MenubarHelperMenuItem[] {
  const { session } = input;
  if (!session) return [];
  if (session.phase === "finishing") return [row("会議の録音を保存しています…", { symbol: "record.circle" })];
  const question = session.question ? (QUESTION_TEXTS[session.question.kind] ?? null) : null;
  return [
    row(`会議の録音中 ${clockText(elapsedOf(session, input.now))}`, { detail: input.place, symbol: "record.circle" }),
    ...(input.coreDown ? [row(TRANSCRIPTION_STOPPED_TEXT, { symbol: "exclamationmark.triangle" })] : []),
    ...(question ? [row(question, { symbol: "questionmark.circle" }), row("会議の録音を続ける", { id: RECORDING_MENU_IDS.continue, symbol: "play.circle" })] : []),
    row("会議の録音を止める", { id: RECORDING_MENU_IDS.stop, symbol: "stop.circle" }),
  ];
}
