// 会議の録音のノートの書き方（コアが書き、画面が開いている編集に同じ操作を当て・時刻のリンクで再生する）。
// 1 行 1 発言で、先頭に時刻のリンク（[0:12:30](<音声>#t=秒)）を置き、話者を付けたら「名前: 」を続ける。
// 行は時刻のリンクの「音声のファイル＋秒」で見分ける（話者の差し込み・行の置き換えが、利用者が直した文の中から同じ行を探すため）

/** 録音のノートの見出し（「AI でまとめる」の結果を入れる所と、起こした文の所。起こし直すときは文字起こしの所だけを置き換える） */
export const SUMMARY_HEADING = "## まとめ";
export const TRANSCRIPT_HEADING = "## 文字起こし";

/** 録音のノートを入れるフォルダ（ノートのフォルダから） */
export const RECORDING_NOTE_FOLDER = "録音";

/** ノートのフォルダからの音声のパス（ノートと同じフォルダ。コアの置き場と、画面の声の見本で同じ） */
export function audioPathFor(notePath: string, audioName: string): string {
  const dir = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/") + 1) : "";
  return `${dir}${audioName}`;
}

/** 経過のミリ秒を 0:12:30 の形にする（時は桁を詰めない） */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * リンクに書く音声のファイルの名前（ノートからの相対）。Markdown のリンクを壊す字（空白・かっこ）と、URL の区切りの字（%・#・?）だけを符号にする
 * （日本語の名前はそのまま読めるように残す）
 */
export const encodeAudioLink = (name: string) => name.replace(/[%\s()#?]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** 秒の書き方（10ms まで。末尾の 0 は落とす。行を見分ける鍵にもなるので、同じ時刻はいつも同じ字になる） */
export const formatSeconds = (ms: number) => String(Math.round(Math.max(0, ms) / 10) / 100);

/** 本文の時刻のリンクの音声を付け替える（Kickoff の中で音声の名前を変えたとき。リンクの音声だけを替え、ほかの文は触らない） */
export const relinkAudio = (text: string, from: string, to: string) => text.split(`](${encodeAudioLink(from)}#t=`).join(`](${encodeAudioLink(to)}#t=`);

/** 行の鍵（音声のファイルの名前＋ファイルの頭からの秒） */
export const lineKey = (audio: string, fileMs: number) => `${audio}#t=${formatSeconds(fileMs)}`;

/** 時刻付きの 1 行。clockMs はノート全体の経過（続きの音声は前の音声の長さを足す）、fileMs は音声のファイルの頭から */
export interface TimedLineParts {
  audio: string;
  fileMs: number;
  clockMs: number;
  speaker: string | null;
  text: string;
}

export function formatTimedLine(p: TimedLineParts): string {
  return `[${formatClock(p.clockMs)}](${encodeAudioLink(p.audio)}#t=${formatSeconds(p.fileMs)}) ${p.speaker ? `${p.speaker}: ` : ""}${p.text}`;
}

const TIMED_LINE = /^\[(\d+:\d{2}:\d{2})\]\(([^)\s]+)#t=(\d+(?:\.\d+)?)\)(?: (.*))?$/;

/** 時刻付きの行を読む（時刻のリンクで始まらない行は null）。rest はリンクの後ろ（「名前: 」を含む） */
export function parseTimedLine(line: string): { key: string; audio: string; fileMs: number; rest: string } | null {
  const m = TIMED_LINE.exec(line);
  if (!m) return null;
  let audio: string;
  try {
    audio = decodeURIComponent(m[2]);
  } catch {
    audio = m[2];
  }
  const fileMs = Math.round(Number(m[3]) * 1000);
  return { key: lineKey(audio, fileMs), audio, fileMs, rest: m[4] ?? "" };
}

/** 起こせなかった区切りの行の頭（足す所を探すときに、時刻付きの行と同じく文字起こしの行として数える） */
export const UNTRANSCRIBED_PREFIX = "（ここは起こせませんでした";

/** 起こせなかった区切りの行（その区切りの「起こし直す」で置き換える） */
export const untranscribedLine = (fromClockMs: number, toClockMs: number) => `${UNTRANSCRIBED_PREFIX} ${formatClock(fromClockMs)}〜${formatClock(toClockMs)}）`;

/** 録音のコマンドが落ちて録り直した所の行の頭（足す所を探すときに、文字起こしの行として数える: 続きの行をこの行の後ろに足すため） */
export const RESTARTED_PREFIX = "（会議の録音のコマンドが止まったので、続きを録り直しました";

/** 録り直した所の行（atClockMs はノート全体の経過で録れた所の終わり、lostMs は録れなかった長さ。Mac の時計で） */
export const restartedLine = (atClockMs: number, lostMs: number) =>
  `${RESTARTED_PREFIX}。${formatClock(atClockMs)} のあと約 ${Math.max(1, Math.round(lostMs / 1000))} 秒は録れていません）`;

/** 録音のノートの初めの中身（題・まとめ・文字起こしの見出し。文字起こしの見出しの下に後から足していく） */
export function recordingNoteTemplate(title: string): string {
  return `# ${title}\n\n${SUMMARY_HEADING}\n\n${TRANSCRIPT_HEADING}\n\n`;
}
