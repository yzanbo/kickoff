// ノートの名前の決まり（ファイル名に使えない文字の置き換え・重ならない名前・チャットから作るノートの自動の名前・既定の親フォルダの名前・共通のフォルダ名）。
// コアと画面で同じ結果にする。名前の空白はそのまま使う（既定の親フォルダの名前だけは空白を入れない）

/** ファイル名の長さの上限（文字。拡張子を除く） */
const MAX_NAME_CHARS = 80;

/** 名前がないときの名前 */
const UNTITLED = "無題のノート";

/**
 * ファイル名・フォルダ名に使える形にする（/・:・\・制御文字は「-」に、改行・タブなど続く空白は 1 つの空白に、前後の空白と
 * 先頭の「.」（隠しファイルになる）は除く。長すぎれば切る。空になれば「無題のノート」）。そろえた名前をもう一度渡しても変わらない
 * （変わると、そろえた名前で承認を聞いたあと、もう一度そろえて別のものを指す）
 */
export function safeNoteName(name: string): string {
  const cleaned = name
    // 改行・タブなどの空白は 1 つの空白に（制御文字として「-」にしない）
    .replace(/\s+/g, " ")
    .replace(/[/\\:\u0000-\u001f\u007f]/g, "-")
    // 「. .案」のように「.」と空白が交ざっていても、1 回で外す
    .replace(/^[\s.]+/, "")
    .trim();
  return [...cleaned].slice(0, MAX_NAME_CHARS).join("").trim() || UNTITLED;
}

/**
 * ノートの親フォルダの既定の名前（アプリ名を小文字にし、空白は「-」に。Kickoff → kickoff、Kickoff Dev → kickoff-dev）。
 * すべてのノートのパスに入るので、ここだけは空白を入れない（コマンドで扱いやすく）
 */
export function defaultNotesFolderName(appName: string): string {
  return appName.trim().toLowerCase().replace(/\s+/g, "-");
}

/**
 * 共通のノート（どのプロジェクトにも属さないノート）の既定のフォルダ名（ノートの親フォルダの下）。画面の言葉によらず同じ名前にする
 * （言語を切り替えても同じフォルダを見るように）。プロジェクトのフォルダ名には使わない（projectNoteFolder）
 */
export const COMMON_NOTES_FOLDER = "_common";

/**
 * 共通のチャットの作業フォルダの名前（ノートの親フォルダの下。共通の本体）。隠しフォルダにして、ノートのタブ・Finder の一覧に出さない。
 * 画面の言葉・設定によらず同じ名前。プロジェクトのフォルダ名には使わない（projectNoteFolder）
 */
export const COMMON_WORK_FOLDER = ".common-work";

/**
 * AI に見せないノートのフォルダ名（Kickoff のデータのフォルダの下。ノートの保存先とは切り離す。中にプロジェクトごとのフォルダ（名前はノートのフォルダ名と同じ）と、
 * 共通の分 _common を置く）。画面の言葉・設定によらず同じ名前
 */
export const AI_HIDDEN_NOTES_FOLDER = "_ai-hidden";

/** プロジェクトのノートのフォルダ名に使わない名前（共通のフォルダ。まだ共通がなくても、あとで同じフォルダを指さないように） */
const RESERVED_FOLDERS = [COMMON_NOTES_FOLDER, COMMON_WORK_FOLDER];

/** 新しく作るフォルダの仮の名前（作ったらすぐ一覧の行で名前を変えてもらう。Finder と同じ名前） */
export const UNTITLED_FOLDER = "名称未設定フォルダ";

/** taken と重ならない名前（base・base-2・base-3 …。大文字・小文字の違いは同じ名前とみなす（macOS のファイル名）） */
export function uniqueNoteName(base: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const name = `${base}-${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/**
 * プロジェクトのノートのフォルダ名（設定の親フォルダの下）。base を使える名前にし、ほかのプロジェクト（except 以外）のフォルダ名と重なれば「名前-2」。
 * 別の場所（note_dir）を指すプロジェクトのフォルダ名も使用中に数える（AI に見せないノートのフォルダ名は、note_dir があってもこの名前で引くため）。
 * コアが初めてノートを使ったとき・新しいプロジェクトで決める名前と、画面の新しいプロジェクトのダイアログの見込みで同じ結果にする
 */
export function projectNoteFolder(base: string, projects: readonly { id: number; note_folder: string | null }[], except?: number): string {
  const taken = projects.filter((p) => p.id !== except).flatMap((p) => (p.note_folder ? [p.note_folder] : []));
  // 共通のフォルダ名は使わせない（作業フォルダの名前は safeNoteName が先頭の「.」を除くので出てこないが、決まりとして数える）
  return uniqueNoteName(safeNoteName(base), [...taken, ...RESERVED_FOLDERS]);
}

/**
 * チャットから作るノートの名前（「<チャット名> チャットノート<n>」。n は同じフォルダにある同じチャット名のノートの番号の、いちばん大きいものの次。
 * 1 から）。names は同じフォルダのファイル名（拡張子なし）
 */
export function chatNoteName(chatTitle: string, names: Iterable<string>): string {
  const prefix = `${safeNoteName(chatTitle)} チャットノート`;
  let max = 0;
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const n = Number(name.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${prefix}${max + 1}`;
}

/** 日付の頭（「2026-11-09 」）の形 */
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2} /;

/** その日の日付を頭に付けた名前（「2026-11-09 無題のノート」。日付は手元の時計の日。新しいノートの仮の名前） */
export function datedNoteName(base: string, date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${base}`;
}

/** 名前の頭の日付（「2026-11-09 」）の長さ（なければ 0）。名前を変える欄で、日付を残して後ろだけを選ぶため */
export function noteDatePrefixLength(name: string): number {
  return DATE_PREFIX.exec(name)?.[0].length ?? 0;
}
