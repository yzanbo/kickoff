// 引っ越しの前の控え（保存先の folder-move/backups/<日時>/）。DB の写しと、書き換えるファイルの元の中身・新しい中身。試すたびに新しく取り、前の分は残す
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { FOLDER_MOVE_FOLDER } from "@shared/folderMove/types";
import { DB_FILE } from "@/foundation/core/db/db";
import { hashOf, type MoveStep } from "./steps";

/** 写す量に対して、空いていてほしい量（控えのほかに、書き換えの途中のファイルと DB の書き込みも要る） */
const SPACE_FACTOR = 2;

export interface MoveBackup {
  readonly dir: string;
  /** DB を写す（1 回の起動で 1 つ。空き容量が足りなければ投げる） */
  database(): Promise<void>;
  /** 書き換えるファイルの元の中身と新しい中身を置き、手順にする（target は、動かしたあとの場所） */
  rewrite(source: string, target: string, content: string): Promise<MoveStep>;
}

/** 空き容量が need バイトの 2 倍に足りなければ投げる */
export async function requireSpace(dir: string, need: number): Promise<void> {
  const st = await fs.statfs(dir);
  if (st.bavail * st.bsize < need * SPACE_FACTOR) throw new Error("ディスクの空き容量が足りないので、控えを取れません");
}

export function createBackup(db: DatabaseSync, dataDir: string, now: () => number): MoveBackup {
  const dir = path.join(dataDir, FOLDER_MOVE_FOLDER, "backups", new Date(now()).toISOString().replace(/[:.]/g, "-"));
  let copied: Promise<void> | null = null;
  let files = 0;
  const database = async () => {
    await fs.mkdir(dir, { recursive: true });
    await requireSpace(dir, (await fs.stat(path.join(dataDir, DB_FILE))).size);
    const target = path.join(dir, DB_FILE);
    await fs.rm(target, { force: true });
    db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  };
  return {
    dir,
    database: () => (copied ??= database()),
    async rewrite(source, target, content) {
      const folder = path.join(dir, "files");
      await fs.mkdir(folder, { recursive: true });
      const [before, after] = ["before", "after"].map((name) => path.join(folder, `${files}.${name}`));
      files += 1;
      await fs.copyFile(source, before);
      await fs.writeFile(after, content, { mode: 0o600 });
      const { mtimeMs } = await fs.stat(source);
      return { op: "rewrite", path: target, before, after, beforeHash: hashOf(await fs.readFile(before)), afterHash: hashOf(content), mtimeMs };
    },
  };
}
