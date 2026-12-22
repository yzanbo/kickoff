// 保存していないコードの控え（storage の draft。キーは文書の見分けと同じ「プロジェクト:ワークツリー:パス」。本体はワークツリーが空）の、
// 残してよいか・合計の上限・付け替えと片付け。日数では消さない（消すのは、保存した・捨てた・ゴミ箱に入れた・プロジェクトやワークツリーを消したときだけ）
import { baseName, isUnder, remapPrefix } from "@shared/foundation/path";
import { isSecretFile } from "@shared/foundation/secretFiles";
import { clearStoredIds, readSetting, storedIds, writeSetting, type DocumentDraft } from "@/foundation/ui/storage";
import { storage } from "./storage";

const { draft } = storage.settings;

/** コードの控えの合計の上限（文字）。画面の保存場所はほかの設定と分け合うので、コードだけで埋めない */
export const FILE_DRAFT_LIMIT = 2_000_000;

/** 知らせに添える、場所を使っているファイルの数 */
const NAMED_FILES = 3;

/** 文書の見分け（未保存の登録簿・控えのキー）。root は作業場所の見分け（workplaceKey） */
export const fileDocKey = (root: string, path: string) => `${root}:${path}`;

/** そのファイルの控えの置き場（秘密の値が入っていそうなファイルは、画面の保存に残さない） */
export const fileDraftOf = (path: string) => (isSecretFile(path) ? undefined : draft);

/** ほかのファイルの控えの大きさ（大きい順） */
const othersOf = (key: string) =>
  storedIds(draft)
    .filter((id) => id !== key)
    .map((id) => ({ id, size: readSetting(draft(id))?.text.length ?? 0 }))
    .sort((a, b) => b.size - a.size);

/** この控えを足しても、合計が上限に収まるか */
export const fileDraftFits = (key: string, next: DocumentDraft): boolean => othersOf(key).reduce((sum, d) => sum + d.size, next.text.length) <= FILE_DRAFT_LIMIT;

/** 控えを残せなかったときの知らせ（ほかの控えが場所を使っていれば、その大きいものの名前を添える） */
export function fileDraftLostText(key: string): string {
  const names = othersOf(key)
    .slice(0, NAMED_FILES)
    .map((d) => baseName(d.id.slice(d.id.lastIndexOf(":") + 1)));
  return `書きかけを残せません。保存してください${names.length > 0 ? `（場所を使っている書きかけ: ${names.join("・")}）` : ""}`;
}

/** root の中の控えのキーなら、そのパス（ほかの作業場所のものは null） */
const pathIn = (root: string, key: string) => (key.startsWith(`${root}:`) ? key.slice(root.length + 1) : null);

/** ファイル・フォルダ（paths のどれか）の中に、残っている控えがあるか */
export const fileDraftUnder = (root: string, paths: readonly string[]): boolean =>
  storedIds(draft).some((key) => {
    const at = pathIn(root, key);
    return at !== null && paths.some((path) => isUnder(at, path));
  });

/** ゴミ箱に入れたファイル・フォルダの中の控えを消す */
export function forgetFileDrafts(root: string, path: string) {
  clearStoredIds(draft, (key) => {
    const at = pathIn(root, key);
    return at !== null && isUnder(at, path);
  });
}

/** 名前を変えたファイル・フォルダの中の控えを、新しいパスへ移す（開いていないファイルの控えも付いていくように） */
export function moveFileDrafts(root: string, from: string, to: string) {
  for (const key of storedIds(draft)) {
    const at = pathIn(root, key);
    if (at === null || !isUnder(at, from)) continue;
    const next = remapPrefix(at, from, to);
    // 秘密のファイルの名前に変えたら、新しい名前では残さない（前の名前のまま置く）
    if (isSecretFile(next)) continue;
    // 移せなければ元のまま残す（消えるより、前のパスに残るほうがよい）
    if (writeSetting(draft(fileDocKey(root, next)), readSetting(draft(key)))) writeSetting(draft(key), null);
  }
}
