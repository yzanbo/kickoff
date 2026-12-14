// メニューバーのメニューに足す会議の録音の行（純粋な関数）。材料はメインが録音のコマンドから直に受けた様子なので、コアが止まっていても経過と停止を出せる
import { recorderAlertText } from "@shared/meetingRecording/alerts";
import type { MeetingRecordingMenuPlace } from "@shared/meetingRecording/types";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { clockText, elapsedOf, type RecorderSession } from "./recorderModel";

/** 選んだ行の ID（menubar の部品が行の ID を包んで返す） */
export const RECORDING_MENU_IDS = { stop: "stop", continue: "continue", privacy: "privacy" } as const;

/** メニューに出す知らせの数（新しいほうから。マイクの切り替えが続いてもメニューを長くしない） */
const SHOWN_NOTICES = 2;

/** 置き場所を選んで始める行の ID の頭（後ろは置き場所の key） */
const START_PREFIX = "start:";

/** 選んだ行が置き場所なら、その key（ほかの行は null） */
export const startKeyOf = (id: string): string | null => (id.startsWith(START_PREFIX) ? id.slice(START_PREFIX.length) : null);

/** コアが止まって作り直されないときの文（録音は続き、文字は次にコアが動いたときに追いつく） */
export const TRANSCRIPTION_STOPPED_TEXT = "文字起こしが止まっています（会議の録音は続いています）";

type MenuRow = Extract<MenubarHelperMenuItem, { kind: "item" }>;

const row = (title: string, opts: { id?: string; detail?: string | null; symbol?: string } = {}): MenuRow => ({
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
 * 出す行。録っていなければ「会議の録音を始める」の入れ子のメニュー（置き場所はコアが並べたもの。並べる所がない・コアが止まっていれば出さない）、
 * 起こしている間はそのこと。録っている間は経過と置き場所・答えを待つ問いと「続ける」・新しい知らせ（Mac の音を録れていなければ許可を開く行）・「止める」を出し（録音は同時に 1 つなので始める行は出さない）、
 * コアが止まっていれば文字起こしが止まっていることも出す。止めてまとめている間は、そのことだけを出す
 */
export function recordingMenuItems(input: {
  session: RecorderSession | null;
  now: number;
  place: string | null;
  coreDown: boolean;
  spawning: boolean;
  places: readonly MeetingRecordingMenuPlace[];
}): MenubarHelperMenuItem[] {
  const { session } = input;
  if (!session) {
    if (input.spawning) return [row("会議の録音を始めています…", { symbol: "record.circle" })];
    if (input.coreDown || input.places.length === 0) return [];
    const submenu = input.places.map((p) => row(p.label, { id: START_PREFIX + p.key }));
    return [{ ...row("会議の録音を始める", { symbol: "record.circle" }), submenu }];
  }
  if (session.phase === "finishing") return [row("会議の録音を保存しています…", { symbol: "record.circle" })];
  const question = session.question ? recorderAlertText(session.question.kind, null) : null;
  const notices = session.notices.slice(-SHOWN_NOTICES).reverse();
  const noSystemAudio = session.notices.some((n) => n.kind === "no_system_audio");
  return [
    row(`会議の録音中 ${clockText(elapsedOf(session, input.now))}`, { detail: input.place, symbol: "record.circle" }),
    ...(input.coreDown ? [row(TRANSCRIPTION_STOPPED_TEXT, { symbol: "exclamationmark.triangle" })] : []),
    ...(question ? [row(question, { symbol: "questionmark.circle" }), row("会議の録音を続ける", { id: RECORDING_MENU_IDS.continue, symbol: "play.circle" })] : []),
    ...notices.map((n) => row(recorderAlertText(n.kind, n.detail), { symbol: "exclamationmark.triangle" })),
    ...(noSystemAudio ? [row("Mac の音の許可を開く", { id: RECORDING_MENU_IDS.privacy, symbol: "gearshape" })] : []),
    row("会議の録音を止める", { id: RECORDING_MENU_IDS.stop, symbol: "stop.circle" }),
  ];
}
