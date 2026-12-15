// CLI が自分で書き換える JSON ファイルの 3 者マージと、一時ファイル＋権限転写＋改名による安全な書き込み
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Invalid } from "@/foundation/core/errors";

/** 一時ファイルの接頭辞（見張り側がこれを見て無視する） */
export const AI_CONFIG_TMP_PREFIX = ".kickoff-aiconfig-tmp-";

/** 中身の SHA-256 指紋（folderFiles と同じ方式） */
export function contentHash(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/** 3 つの JSON オブジェクト（開いたとき・書きかけ・最新）を重ね合わせ、利用者が変えたキーだけを最新へ反映する */
function mergeObjects(
  base: Record<string, unknown>,
  edited: Record<string, unknown>,
  latest: Record<string, unknown>,
  prefix: string,
  conflicts: string[],
): Record<string, unknown> {
  // 最新のキー順を優先して保ちつつ、利用者が新しく足したキーを末尾に並べる
  const keys: string[] = [...Object.keys(latest)];
  for (const k of Object.keys(edited)) if (!keys.includes(k)) keys.push(k);
  for (const k of Object.keys(base)) if (!keys.includes(k)) keys.push(k);

  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const hasBase = Object.prototype.hasOwnProperty.call(base, k);
    const hasEdited = Object.prototype.hasOwnProperty.call(edited, k);
    const hasLatest = Object.prototype.hasOwnProperty.call(latest, k);
    const bv = base[k];
    const ev = edited[k];
    const lv = latest[k];
    const keyPath = prefix ? `${prefix}.${k}` : k;

    const userChanged = hasBase !== hasEdited || (hasBase && !deepEqual(bv, ev));
    const externalChanged = hasBase !== hasLatest || (hasBase && !deepEqual(bv, lv));

    if (!userChanged) {
      if (hasLatest) out[k] = lv;
    } else if (!externalChanged) {
      if (hasEdited) out[k] = ev;
    } else if (hasEdited === hasLatest && (!hasEdited || deepEqual(ev, lv))) {
      if (hasEdited) out[k] = ev;
    } else if (hasBase && hasEdited && hasLatest && isPlainObject(bv) && isPlainObject(ev) && isPlainObject(lv)) {
      out[k] = mergeObjects(bv, ev, lv, keyPath, conflicts);
    } else {
      conflicts.push(keyPath);
    }
  }
  return out;
}

export type MergeJsonResult =
  | { ok: true; merged: string }
  | { ok: false; conflictKeys: string[] };

/**
 * CLI が書き換える JSON ファイル（~/.claude.json・.claude/settings.local.json 等）の 3 者マージ。
 * 書きかけが JSON として壊れていれば Invalid を投げる。同じキーを両方が別の値に変えたときだけ衝突を返す
 */
export function mergeJsonThreeWay(baseText: string, editedText: string, latestText: string): MergeJsonResult {
  let editedObj: unknown;
  try {
    editedObj = JSON.parse(editedText);
  } catch {
    throw new Invalid("JSON の書き方に誤りがあるため保存できません");
  }
  if (!isPlainObject(editedObj)) {
    throw new Invalid("JSON の先頭がオブジェクトではないため保存できません");
  }
  let baseObj: unknown;
  let latestObj: unknown;
  try {
    baseObj = baseText.trim() ? JSON.parse(baseText) : {};
    latestObj = latestText.trim() ? JSON.parse(latestText) : {};
  } catch {
    // 元のファイルや最新が壊れていれば重ね合わせられないので衝突扱いにする
    return { ok: false, conflictKeys: ["(root)"] };
  }
  if (!isPlainObject(baseObj) || !isPlainObject(latestObj)) {
    return { ok: false, conflictKeys: ["(root)"] };
  }
  const conflicts: string[] = [];
  const mergedObj = mergeObjects(baseObj, editedObj, latestObj, "", conflicts);
  if (conflicts.length > 0) return { ok: false, conflictKeys: conflicts };
  // 最新ファイルの末尾改行の有無と 2 スペース字下げを保つ
  const trailingNewline = latestText.endsWith("\n") ? "\n" : "";
  return { ok: true, merged: JSON.stringify(mergedObj, null, 2) + trailingNewline };
}

/**
 * 一時ファイルへ書き込んで元のファイルの権限（mode）を写してから、実体のパスへ名前を替える。
 * CLI が書き込み途中を読んで壊れないようにし、0600 などの狭い権限も保つ
 */
export async function writeAtomicPreserveMode(targetRealPath: string, content: string): Promise<{ hash: string }> {
  const dir = path.dirname(targetRealPath);
  await fs.mkdir(dir, { recursive: true });
  let mode: number | null = null;
  try {
    const stat = await fs.stat(targetRealPath);
    mode = stat.mode & 0o777;
  } catch {
    mode = null;
  }
  const tmpName = `${AI_CONFIG_TMP_PREFIX}${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  const tmpPath = path.join(dir, tmpName);
  try {
    await fs.writeFile(tmpPath, content, { encoding: "utf8", mode: mode ?? 0o644 });
    if (mode !== null) await fs.chmod(tmpPath, mode);
    await fs.rename(tmpPath, targetRealPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
  return { hash: contentHash(content) };
}
