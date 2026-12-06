// ショートカットの書き出し・読み込みの計算: 既定から変えたキーだけの JSON のファイル（ほかの Mac・もう一方の Kickoff へ写す）と、
// 読み込む前に見せる「変わるキー」と「読み込めない行」。読み込むと、いまの変えたキーをファイルのキーで置き換える
// （ファイルにない操作・読み込めない行の操作は既定のキーに戻す。写した先が写した元と同じキーになるように）
import {
  canLeaveKeys,
  currentKeysOf,
  defaultKeysOf,
  digitModifiersOf,
  isChangeable,
  isKeyCombo,
  judgeKeys,
  keyChipsOf,
  keyLabel,
  whereOf,
  type Command,
  type KeyCombo,
  type KeyEntry,
  type KeyOverrides,
  type LocalKey,
} from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { sameKeyList, shortcutGroups } from "./shortcutsModel";

/** ファイルの種類の印 */
const FILE_FORMAT = "kickoff-shortcuts";
/** ファイルの形の番号（形を変えたら上げる。読めるのはこの番号まで） */
const FILE_VERSION = 1;
/** 読み込むファイルの大きさの上限（変えたキーだけなので、ふつうは数 KB） */
export const SHORTCUTS_FILE_MAX_BYTES = 1024 * 1024;
/** 読み込む行の数の上限 */
const FILE_MAX_ROWS = 2000;
/** 書き出すファイルの名前 */
export const SHORTCUTS_FILE_NAME = "kickoff-shortcuts.json";

/** ファイルの 1 行（title は人が読むためのもので、読み込むときは id で操作を引く） */
interface ShortcutsFileRow {
  id: string;
  title: string;
  keys: KeyCombo[];
}

/** 書き出すファイル（外に出る形なので snake_case） */
interface ShortcutsFile {
  format: typeof FILE_FORMAT;
  version: number;
  exported_at: string;
  shortcuts: ShortcutsFileRow[];
}

/** 書き出すファイルの中身（既定から変えた行だけ。付け替えで外れたキーも、その行のいまのキーとして入る。並びは設定の欄と同じ） */
export function shortcutsFileText(entries: readonly KeyEntry[], overrides: KeyOverrides, exportedAt: string): string {
  const shortcuts = shortcutGroups(entries, overrides, "")
    .flatMap((group) => group.rows)
    .filter((row) => row.changed)
    .map((row) => ({ id: row.entry.id, title: row.entry.title, keys: [...currentKeysOf(row.entry, overrides)] }));
  const file: ShortcutsFile = { format: FILE_FORMAT, version: FILE_VERSION, exported_at: exportedAt, shortcuts };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** 読んだ 1 行（id・keys の形が違えば null） */
export interface ReadRow {
  id: string | null;
  title: string | null;
  keys: readonly string[] | null;
}

/** ファイルを読んだ結果（ファイルとして読めなければ、その理由） */
export type ReadShortcutsFile = { ok: true; rows: ReadRow[] } | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isKeyList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 64 && value.every((combo) => typeof combo === "string" && combo.length > 0 && combo.length <= 64);

/** 書き出したファイルの文を読む（行の中身はまだ確かめない。importPlanOf が確かめる） */
export function readShortcutsFile(text: string): ReadShortcutsFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON のファイルとして読めません。" };
  }
  if (!isRecord(data) || data.format !== FILE_FORMAT || !Array.isArray(data.shortcuts)) return { ok: false, error: "Kickoff のショートカットを書き出したファイルではありません。" };
  if (typeof data.version !== "number" || data.version > FILE_VERSION) return { ok: false, error: "この Kickoff より新しい Kickoff で書き出したファイルなので読めません。Kickoff を新しくしてから読み込んでください。" };
  if (data.shortcuts.length > FILE_MAX_ROWS) return { ok: false, error: `行が多すぎます（${FILE_MAX_ROWS} 行まで）。` };
  const rows = data.shortcuts.map((item): ReadRow => {
    const row = isRecord(item) ? item : {};
    return {
      id: typeof row.id === "string" && row.id.length > 0 && row.id.length <= 200 ? row.id : null,
      title: typeof row.title === "string" ? row.title.slice(0, 200) : null,
      keys: isKeyList(row.keys) ? row.keys : null,
    };
  });
  return { ok: true, rows };
}

/** 読み込むと変わる行（before・after はその操作のいまのキーと、読み込んだあとのキー） */
export interface ImportChange {
  entry: KeyEntry;
  before: readonly KeyCombo[];
  after: readonly KeyCombo[];
}

/** 読み込めない行（label は操作の名前で、その操作がなければファイルの名前か id。where はその操作の効く場所（なければ null）） */
export interface ImportSkip {
  label: string;
  where: string | null;
  keys: string;
  reason: string;
}

export interface ImportPlan {
  changes: ImportChange[];
  skipped: ImportSkip[];
}

/** キーの並びの表示（1〜9 の項目は「⌃1〜⌃9」。なければ「なし」） */
export const keysTextOf = (entry: KeyEntry, keys: readonly KeyCombo[], mac = IS_MAC): string =>
  keys.length > 0
    ? keyChipsOf(entry, keys, mac)
        .map((chip) => chip.label)
        .join("・")
    : "なし";

/** 操作の行ごとの確かめ（ほかの行によらないもの）。読み込めなければ理由 */
function rowProblemOf(entry: KeyEntry | undefined, keys: readonly string[]): string | null {
  if (!entry) return "この Kickoff にはない操作です";
  if (!isChangeable(entry)) return "変えられないキーです";
  if (!keys.every(isKeyCombo)) return "読めないキーの書き方があります";
  if ("digits" in entry && entry.digits && digitModifiersOf(keys) === null) return "1〜9 のキーがそろっていません";
  if (!canLeaveKeys(entry, keys)) return "閉じる・やめる・決めるのキーは、全部は外せません";
  return null;
}

/** 読み込める行（index はファイルの中の順。読み込めない行をファイルの順に並べる） */
interface AcceptedRow {
  entry: Command | LocalKey;
  keys: readonly KeyCombo[];
  index: number;
}

/** 読み込める行だけで作った、読み込んだあとの変えたキー */
const overridesOf = (accepted: ReadonlyMap<string, AcceptedRow>): KeyOverrides => Object.fromEntries([...accepted].map(([id, row]) => [id, row.keys]));

/** 読み込んだあとのキー（next）で、断るキー・ぶつかるキーになる最初の行と、その理由（なければ null） */
function firstRefused(rows: readonly AcceptedRow[], entries: readonly KeyEntry[], next: KeyOverrides, mac: boolean): (AcceptedRow & { reason: string }) | null {
  for (const row of rows) {
    const verdict = judgeKeys(row.entry, row.keys, entries, next, mac);
    if (verdict.kind === "refuse") return { ...row, reason: verdict.reason };
    if (verdict.kind === "clash") return { ...row, reason: verdict.clashes.map((clash) => clash.message).join("。") };
  }
  return null;
}

/**
 * ファイルの行から、読み込むと変わる行と読み込めない行を決める。entries はキーの登録の一覧の全部、overrides はいまの変えたキー。
 * 読み込めるのは、操作があって変えられ、キーが読めて、読み込んだあとのキー（ほかの操作は既定のキー）で断るキー・ぶつかるキーにならない行。
 * ぶつかる行を外すと、その操作は既定のキーに戻ってほかの行とぶつかることがあるので、ぶつかる行がなくなるまで確かめ直す
 */
export function importPlanOf(rows: readonly ReadRow[], entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): ImportPlan {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const skipped: { index: number; skip: ImportSkip }[] = [];
  const seen = new Set<string>();
  const accepted = new Map<string, AcceptedRow>();
  rows.forEach((row, index) => {
    const entry = row.id === null ? undefined : byId.get(row.id);
    const keys = row.keys ?? [];
    const problem = row.id === null || row.keys === null ? "行の形が違います" : seen.has(row.id) ? "同じ操作の行が前にあります" : rowProblemOf(entry, keys);
    if (row.id !== null) seen.add(row.id);
    if (problem === null && entry && isChangeable(entry)) {
      accepted.set(entry.id, { entry, keys, index });
      return;
    }
    const label = entry?.title ?? row.title ?? row.id ?? "（名前のない行）";
    // 操作がない・読めない書き方のある行も、読める書き方のキーは表示の形で出す
    const shown = entry && keys.every(isKeyCombo) ? keysTextOf(entry, keys, mac) : keys.map((combo) => (isKeyCombo(combo) ? keyLabel(combo, mac) : combo)).join("・") || "なし";
    skipped.push({ index, skip: { label, where: entry ? whereOf(entry) : null, keys: shown, reason: problem ?? "" } });
  });

  // 読み込んだあとのキーで、断るキー・ぶつかるキーになる行を 1 つずつ外す（外すたびに確かめ直す）
  for (;;) {
    const bad = firstRefused([...accepted.values()], entries, overridesOf(accepted), mac);
    if (!bad) break;
    skipped.push({ index: bad.index, skip: { label: bad.entry.title, where: whereOf(bad.entry), keys: keysTextOf(bad.entry, bad.keys, mac), reason: bad.reason } });
    accepted.delete(bad.entry.id);
  }

  const next = overridesOf(accepted);
  const changes = shortcutGroups(entries, overrides, "", mac)
    .flatMap((group) => group.rows)
    .filter((row) => row.changeable)
    .map((row) => ({ entry: row.entry, before: currentKeysOf(row.entry, overrides), after: currentKeysOf(row.entry, next) }))
    .filter((change) => !sameKeyList(change.before, change.after));
  return { changes, skipped: skipped.sort((a, b) => a.index - b.index).map((s) => s.skip) };
}

/** 変わる行のあとのキーが既定のキーか（読み込み前の確かめに「既定」と添える） */
export const isDefaultAfter = (change: ImportChange): boolean => sameKeyList(change.after, defaultKeysOf(change.entry));
