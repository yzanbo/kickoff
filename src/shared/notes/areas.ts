// ノートの置き場（ふつうのノート / AI に見せないノート）。コア・画面・スマホで同じ一覧と呼び名を使う

/**
 * ノートの置き場。notes = ふつうのノート（ノートのフォルダ。AI が読み書きする）/ ai_hidden = AI に見せないノート
 * （Kickoff のデータのフォルダの下の _ai-hidden。AI に場所を渡さず、読むのも断る）。API で省いたときは notes
 */
export const NOTE_AREAS = ["notes", "ai_hidden"] as const;
export type NoteArea = (typeof NOTE_AREAS)[number];

/** 置き場の画面の呼び名 */
export const NOTE_AREA_LABELS: Record<NoteArea, string> = { notes: "ノート", ai_hidden: "AI に見せないノート" };

/**
 * ふつうのノートを AI に見せないノートへ入れるときの、そのノート（フォルダなら中のノート）のノートのチャットの扱い。
 * trash = チャットも一緒にゴミ箱へ（ノートとのつながりを外して入れる。戻すとふつうのチャット）/ keep = ノートとのつながりを外し、ふつうのチャットとして残す
 */
export const HIDE_NOTE_CHATS = ["trash", "keep"] as const;
export type HideNoteChats = (typeof HIDE_NOTE_CHATS)[number];

/** 入れるノートにノートのチャットがあるのに扱い（HideNoteChats）を選んでいないときの 409 の印（画面が聞いてから選び直して送る） */
export const NOTE_CHATS_CHOICE_REQUIRED = "note_chats_choice_required";

/**
 * プロジェクトをゴミ箱に入れるときの AI に見せないノートの扱い（そのプロジェクトに AI に見せないノートがあるときだけ確かめの中で聞く）。
 * keep = 残す（初め。プロジェクトを本当に消しても _ai-hidden のフォルダは残る）/ delete = 本当に消すとき（3 日後・「今すぐ消す」）に一緒に消す。
 * 選んだ値は projects のゴミ箱の行に PROJECT_TRASH_AI_HIDDEN_KEY のキーで持つ
 */
export const PROJECT_TRASH_AI_HIDDEN = ["keep", "delete"] as const;
export type ProjectTrashAiHidden = (typeof PROJECT_TRASH_AI_HIDDEN)[number];
export const PROJECT_TRASH_AI_HIDDEN_KEY = "ai_hidden_notes";
export const PROJECT_TRASH_AI_HIDDEN_LABELS: Record<ProjectTrashAiHidden, string> = { keep: `${NOTE_AREA_LABELS.ai_hidden}を残す`, delete: "プロジェクトと一緒に消す" };

/** 省いた置き場を notes と読む（知らせ・タブ・API の area は、ふつうのノートなら省く決まり） */
export const areaOrNotes = (area: NoteArea | undefined): NoteArea => area ?? "notes";

/** 外から来た値（別ウィンドウの URL・ドラッグの中身など）を置き場として読む（置き場でなければ notes） */
export const readNoteArea = (value: unknown): NoteArea => (NOTE_AREAS.find((a) => a === value) ?? "notes");

/** API・知らせ・タブに付ける置き場（ふつうのノートは省く） */
export const areaField = (area: NoteArea): { area?: NoteArea } => (area === "notes" ? {} : { area });

/** AI に見せないノートの、覚えのキーでの頭（ノートのパスは「.」で始まる名前を持てないので、ふつうのノートのパスと重ならない） */
const HIDDEN_KEY_HEAD = ".ai_hidden";

/**
 * 画面の覚え（タブ・書きかけ・開いているフォルダ・最後に表示したノートなど、プロジェクトごとのキーと値）でノートを見分けるパス。
 * ふつうのノートはパスのまま（前からの覚えをそのまま読む）、AI に見せないノートは頭に「.ai_hidden/」（置き場の根 "" は「.ai_hidden」）。
 * フォルダの中かの判定（isUnder）・付け替え（remapPrefix）は、このパスのままでも置き場をまたがない
 */
export const noteKeyPath = (area: NoteArea, path: string): string => (area === "notes" ? path : path ? `${HIDDEN_KEY_HEAD}/${path}` : HIDDEN_KEY_HEAD);

/** noteKeyPath の逆（置き場とパスに分ける） */
export function noteOfKeyPath(key: string): { area: NoteArea; path: string } {
  if (key === HIDDEN_KEY_HEAD) return { area: "ai_hidden", path: "" };
  if (key.startsWith(`${HIDDEN_KEY_HEAD}/`)) return { area: "ai_hidden", path: key.slice(HIDDEN_KEY_HEAD.length + 1) };
  return { area: "notes", path: key };
}
