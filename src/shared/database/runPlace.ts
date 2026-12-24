// SQL を流した先・表の行を読んだ先（どの DB か）の見分け。接続の ID だけでは、同じ接続のままつなぎ先を編集したときに、
// 前の DB の結果へ新しい DB の行を足したり、前の DB の行に書いた変更を新しい DB に保存したりしてしまう。
// 画面は結果がどの DB のものかを覚え、コアは頼みに添えられた印（connectionPlaceOf）が、いまの接続と違えば流さない
import { isFileDb } from "./connectionShape";
import type { DbConnection, DbObjectPath } from "./types";

type PlaceFields = Pick<DbConnection, "id" | "engine" | "host" | "port" | "database" | "username" | "file_path" | "ssh" | "prep">;

/** つなぎ先の印（同じなら同じ DB。ユーザーが替わると見える行も変わるので含める。パスワード・名前・守りの設定は含めない） */
export const connectionPlaceOf = (c: PlaceFields): string => JSON.stringify([c.id, c.engine, c.host, c.port, c.database, c.username, c.file_path, c.ssh, c.prep?.tunnel ?? null]);

/** テーブルのタブが読み書きする接続。DB の名前はタブが持つので、接続の既定の DB だけを替えても、読む先は変わらない */
export const tableConnectionOf = <C extends PlaceFields>(c: C, path: DbObjectPath): C => ({ ...c, database: path.database ?? c.database });

/** 流す先の印。SQLite の相対のパスは、作業場所ごとに別のファイルを指すので、作業場所も含める */
export const runPlaceOf = (c: PlaceFields, worktree: string | null): string => JSON.stringify([connectionPlaceOf(c), isFileDb(c.engine) ? worktree : null]);
