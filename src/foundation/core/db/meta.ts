// この DB だけの覚え（meta の表。設定ではないので、画面の設定には出ない）
import type { DatabaseSync } from "node:sqlite";

/** 覚えを読む（なければ null） */
export function readMeta(db: DatabaseSync, key: string): string | null {
  return (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}

/** 覚えを書く（null なら消す） */
export function writeMeta(db: DatabaseSync, key: string, value: string | null): void {
  if (value === null) db.prepare("DELETE FROM meta WHERE key = ?").run(key);
  else db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}
