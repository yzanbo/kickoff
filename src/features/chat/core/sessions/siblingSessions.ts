// ほかの Kickoff（製品版から見た開発版・開発版から見た製品版）が使っている AI の会話を調べる。
// どちらの Kickoff も同じ ~/.claude・~/.codex・~/.gemini に会話を置き、開発版のデータは製品版から写して作る（同じチャットが同じ会話を指す）ので、
// 片方で使わなくなった会話を消すと、もう片方のチャットの会話が続かなくなる。消す前にほかの Kickoff の DB を読むだけで開いて確かめる
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { appDataDir } from "@/foundation/core/system/appEnv";
import { realPathLoose } from "@/foundation/core/system/paths";
import { timed } from "@/foundation/core/system/stallWatch";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE } from "@/foundation/core/db/db";
import { heldSessionIds, type SessionHolders } from "./sessionUse";

/**
 * ids のうち、ほかの Kickoff が使っているもの（数える所は sessionUse.ts）。読めない DB があれば "unreadable"
 * （使っているかが分からないので、消さず、覚えも外さない。「使っている」にすると、覚えだけが消えて会話を見失う）
 */
export type SessionsUsedElsewhere = (ids: string[]) => Set<string> | "unreadable";
/** ほかの Kickoff の DB を調べる関数（holders: chat の表のほかで会話の ID を持つ所を、相手の DB で読む関数。createChat が渡す） */
export type SiblingSessionCheck = (ids: string[], holders: SessionHolders) => Set<string> | "unreadable";

/** 自分の保存先（dataDir）でない製品版・開発版の保存先の DB を調べる関数を作る（DB のファイルも控えもなければ、その Kickoff は使っていない） */
export function siblingSessionCheck(dataDir: string, appDataRoot: string): SiblingSessionCheck {
  const self = realPathLoose(dataDir);
  const others = [appDataDir(appDataRoot, "production"), appDataDir(appDataRoot, "development")].filter((dir) => realPathLoose(dir) !== self);
  return (ids, holders) => {
    const used = new Set<string>();
    if (ids.length === 0) return used;
    for (const dir of others) {
      const file = path.join(dir, DB_FILE);
      if (!fs.existsSync(file)) {
        // DB だけがない（控えに戻している途中・壊れてまだ戻していない）なら、戻したあとに使うものが分からない
        if ([DB_BACKUPS_FOLDER, DB_RESTORE_FILE].some((name) => fs.existsSync(path.join(dir, name)))) return "unreadable";
        continue;
      }
      const found = usedIn(file, ids, holders);
      if (found === "unreadable") return found;
      for (const id of found) used.add(id);
    }
    return used;
  };
}

/**
 * 1 つの DB で使われている ID（読むだけで開く）。開けない・表や列が違う（相手の版が違う）ときは "unreadable"。
 * openDb を通らず SQL の名前が付かないので、詰まりの見張りに出る名前を全体に付ける
 */
const usedIn = timed("chat:sessions-elsewhere", (file: string, ids: string[], holders: SessionHolders): Set<string> | "unreadable" => {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return heldSessionIds(db, ids, holders, "sibling");
  } catch {
    return "unreadable";
  } finally {
    db?.close();
  }
});
