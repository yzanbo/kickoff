// 写し置き場の補助（フォルダの中身収集・バイナリ判定・リンク記憶の型）
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { AiConfigScope, AiConfigSnapshotMeta } from "@shared/aiConfig/types";
import { toApiPath } from "@/foundation/core/system/paths";
import { AI_CONFIG_MAX_BYTES } from "./paths";

export interface StoredEntryMeta {
  realPath: string;
  logicalPath: string;
  scope: AiConfigScope;
  initial: AiConfigSnapshotMeta | null;
  saved: AiConfigSnapshotMeta[];
  deleted: AiConfigSnapshotMeta | null;
}

export interface RememberedLink {
  linkAbsPath: string;
  target: string;
  logicalPath: string;
  scope: AiConfigScope;
  deletedAt: number;
}

export interface StoredDirSnapshot {
  files: { rel: string; content: string }[];
  unrestorable: string[];
}

export const snapshotKeyHash = (realPath: string): string => crypto.createHash("sha256").update(realPath).digest("hex");

/** バイナリ判定（先頭 8KB に NUL バイトがあればバイナリとみなす） */
function isBinaryBuffer(buf: Buffer): boolean {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) if (buf[i] === 0) return true;
  return false;
}

/** フォルダ内のファイルをテキスト・戻せない一覧（1MB 超・バイナリ）に分けて集める */
export async function collectDirSnapshot(dirRealPath: string): Promise<StoredDirSnapshot> {
  const files: { rel: string; content: string }[] = [];
  const unrestorable: string[] = [];
  const walk = async (cur: string, relBase: string) => {
    for (const entry of await fsp.readdir(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile()) {
        const stat = await fsp.stat(full);
        if (stat.size > AI_CONFIG_MAX_BYTES) {
          unrestorable.push(`${toApiPath(rel)} (${Math.round(stat.size / 1024)}KB)`);
          continue;
        }
        const buf = await fsp.readFile(full);
        if (isBinaryBuffer(buf)) {
          unrestorable.push(`${toApiPath(rel)} (バイナリ・${stat.size}B)`);
          continue;
        }
        files.push({ rel: toApiPath(rel), content: buf.toString("utf8") });
      }
    }
  };
  await walk(dirRealPath, "");
  return { files, unrestorable };
}
