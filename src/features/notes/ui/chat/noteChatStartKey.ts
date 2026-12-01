// ノートのチャットの最初の指示の書きかけのキー（純粋）: 「プロジェクト:ノートのパス」と、動かした・ゴミ箱に入れた・プロジェクトを消したときの付け替え
import { isUnder, remapPrefix } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";

/** 書きかけのキー */
export const noteChatStartKey = (projectId: number, path: string): string => `${projectId}:${path}`;

/** キーをプロジェクトとパスに分ける（形の合わないキーは null） */
function parseKey(key: string): { projectId: number; path: string } | null {
  const at = key.indexOf(":");
  const projectId = Number(key.slice(0, at));
  return at > 0 && Number.isInteger(projectId) ? { projectId, path: key.slice(at + 1) } : null;
}

/** 動かしたノート・フォルダ（from）の中の書きかけの、動かした先のキー（関係なければ null。フォルダを動かしたら中のノートの分も付いていく。別のプロジェクトへも） */
export function movedStartKey(key: string, move: { projectId: number; from: string; to: string; toProjectId: number }): string | null {
  const parsed = parseKey(key);
  if (!parsed || parsed.projectId !== move.projectId || !isUnder(parsed.path, move.from) || move.from === "") return null;
  return noteChatStartKey(move.toProjectId, remapPrefix(parsed.path, move.from, move.to));
}

/** 動かした先の置き場に最初の指示の書きかけを付け替えるか（AI に見せないノートはノートのチャットを持てないので、入れたときは消す。出すときに戻ってこないように） */
export const keepsStartDraft = (toArea: NoteArea): boolean => toArea !== "ai_hidden";

/** そのプロジェクトの、path（省けばすべて。フォルダならその中も）の書きかけか（ゴミ箱に入れた・プロジェクトを消したときに消す） */
export function isStartKeyUnder(key: string, projectId: number, path?: string): boolean {
  const parsed = parseKey(key);
  return parsed !== null && parsed.projectId === projectId && (path === undefined || isUnder(parsed.path, path));
}

/**
 * そのプロジェクトの、ノートの一覧（files = ノートのファイルのパス）にないノートの書きかけのキーか（Kickoff の外 = Finder・シェルで動かした・消したノートの分。
 * 動かした先は分からないので消す）
 */
export function isStaleStartKey(key: string, projectId: number, files: ReadonlySet<string>): boolean {
  const parsed = parseKey(key);
  return parsed !== null && parsed.projectId === projectId && !files.has(parsed.path);
}
