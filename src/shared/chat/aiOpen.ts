// チャットの AI がノート・家系のチャットを開くツール（kickoff_chat の open_note・open_chat）の、コアと画面で共有する名前と、記録の行に出す文
import { OPEN_PLACE_LABELS, OPEN_PLACES, WORK_OPEN_PLACE_LABELS, WORK_OPEN_PLACES, type OpenPlace, type WorkOpenPlace } from "@shared/chat/openView";

/** ノートを開くツールの名前 */
export const AI_OPEN_NOTE_TOOL = "mcp__kickoff_chat__open_note";

/** 家系のチャットを開くツールの名前 */
export const AI_OPEN_CHAT_TOOL = "mcp__kickoff_chat__open_chat";

/** ノート・チャット用の引数の place の言葉（なければ null） */
const placeLabel = (place: unknown): string | null => (OPEN_PLACES.includes(place as OpenPlace) ? OPEN_PLACE_LABELS[place as OpenPlace] : null);

/** ファイル・変更用の引数の place の言葉（前の記録の行にある side も「右の欄」と読めるまま残す） */
const workPlaceLabel = (place: unknown): string | null =>
  WORK_OPEN_PLACES.includes(place as WorkOpenPlace) ? WORK_OPEN_PLACE_LABELS[place as WorkOpenPlace] : placeLabel(place);

/** 記録の行に出す文（「機能の仕様/図.html（別ウィンドウ）」。場所を省いたら場所は付けない） */
export function describeOpenNote(input: Record<string, unknown>): string {
  const target = typeof input.path === "string" ? input.path : "";
  const place = placeLabel(input.place);
  return place ? `${target}（${place}）` : target;
}

/** 記録の行に出す文（「チャット 12（右の欄）」） */
export function describeOpenChat(input: Record<string, unknown>): string {
  const target = typeof input.chat_id === "number" ? `チャット ${input.chat_id}` : "";
  const place = placeLabel(input.place);
  return place ? `${target}（${place}）` : target;
}

/** 作業場所のファイルを開くツールの名前 */
export const AI_OPEN_FILE_TOOL = "mcp__kickoff_chat__open_file";

/** コミットしていない変更（差分）を開くツールの名前 */
export const AI_OPEN_DIFF_TOOL = "mcp__kickoff_chat__open_diff";

/** 履歴でコミットを開くツールの名前 */
export const AI_OPEN_COMMIT_TOOL = "mcp__kickoff_chat__open_commit";

/** SQL のタブに SQL を入れて開くツールの名前 */
export const AI_OPEN_SQL_TOOL = "mcp__kickoff_chat__open_sql";

/** 家系のチャットの入力欄に下書きを入れるツールの名前 */
export const AI_ADD_DRAFT_TOOL = "mcp__kickoff_chat__add_draft";

/** 記録の行に出す文（「src/a.ts:12（別ウィンドウ）」） */
export function describeOpenFile(input: Record<string, unknown>): string {
  const target = typeof input.path === "string" ? input.path : "";
  const line = typeof input.line === "number" ? `${target}:${input.line}` : target;
  const place = workPlaceLabel(input.place);
  return place ? `${line}（${place}）` : line;
}

/** 記録の行に出す文（「src/a.ts（ツールパネル）」。path を省いたら「変更の全体」） */
export function describeOpenDiff(input: Record<string, unknown>): string {
  const target = typeof input.path === "string" && input.path ? input.path : "変更の全体";
  const place = workPlaceLabel(input.place);
  return place ? `${target}（${place}）` : target;
}

/** 記録の行に出す文（「abc1234 src/a.ts」。path を省いたらコミットだけ） */
export function describeOpenCommit(input: Record<string, unknown>): string {
  const hash = typeof input.hash === "string" ? input.hash : "";
  return typeof input.path === "string" && input.path ? `${hash} ${input.path}` : hash;
}

/** 記録の行に出す文（接続の名前と SQL の 1 行目） */
export function describeOpenSql(input: Record<string, unknown>): string {
  const sql = typeof input.sql === "string" ? (input.sql.trim().split("\n")[0] ?? "") : "";
  return typeof input.connection === "string" && input.connection ? `${input.connection}: ${sql}` : sql;
}

/** 記録の行に出す文（「チャット 12」） */
export function describeAddDraft(input: Record<string, unknown>): string {
  return typeof input.chat_id === "number" ? `チャット ${input.chat_id}` : "";
}
