// SQL を流した先・表の行を読んだ先（どの DB か）の見分け。接続の ID だけでは、同じ接続のままつなぎ先を編集したときに、
// 前の DB の結果へ新しい DB の行を足したり、前の DB の行に書いた変更を新しい DB に保存したりしてしまう
import { isFileDb } from "@shared/database/connectionShape";
import type { DbConnection } from "@shared/database/types";

/** 流す先の印（同じなら同じ DB。ユーザーが替わると見える行も変わるので含める。パスワード・名前・守りの設定は含めない） */
export function runPlaceOf(c: Pick<DbConnection, "id" | "engine" | "host" | "port" | "database" | "username" | "file_path" | "ssh" | "prep">, worktree: string | null): string {
  // SQLite の相対のパスは、作業場所ごとに別のファイルを指す
  return JSON.stringify([c.id, c.engine, c.host, c.port, c.database, c.username, c.file_path, c.ssh, c.prep?.tunnel ?? null, isFileDb(c.engine) ? worktree : null]);
}
