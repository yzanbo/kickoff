// DB クライアントの表示の補助（セルの文・接続の行の説明・列の並べ替えの切り替え）。React に依らない
import type { DbConnection, DbObjectPath, DbSort, DbValue } from "@shared/database/types";
import { isDbBinary, isDbLongText } from "@shared/database/dbValue";
import { formatBytes } from "@shared/foundation/text/bytes";
import { isFileDb } from "@shared/database/connectionShape";

/** セルに出す文（NULL・バイナリの表示・空文字は「（空文字）」・真偽値・長い文字は頭と「…」） */
export function cellText(value: DbValue): string {
  if (value === null) return "NULL";
  if (value === "") return EMPTY_TEXT_LABEL;
  if (isDbBinary(value)) return `バイナリ ${formatBytes(value.bytes)}`;
  if (isDbLongText(value)) return `${value.head}…`;
  return String(value);
}

/**
 * セルの値をコピーする文。null はコピーできない（バイナリ・長い文字は頭しか届いていないので、セルに出した文を値として写さない）。
 * NULL・空文字は空の文（セルに出した「NULL」「（空文字）」を写さない）
 */
export function cellCopyText(value: DbValue): string | null {
  if (value === null || value === "") return "";
  if (isDbBinary(value) || isDbLongText(value)) return null;
  return String(value);
}

/** 空文字のセルに出す文（NULL と見分ける。行の詳細と同じ言葉） */
export const EMPTY_TEXT_LABEL = "（空文字）";

/** セルの値の種類（見た目のクラスに使う。NULL・バイナリ・空文字は薄く、数は右寄せ） */
export function cellKind(value: DbValue): "null" | "binary" | "empty" | "number" | "text" {
  if (value === null) return "null";
  if (value === "") return "empty";
  if (isDbBinary(value)) return "binary";
  if (typeof value === "number") return "number";
  return "text";
}

/** どのプロジェクトにも属さない接続の呼び名（持ち主は共通の見えないプロジェクト。全 DB のいちばん上の欄・接続のホーム・写す元の組の名前） */
export const COMMON_CONNECTIONS_TITLE = "共通の接続";

/** 接続を作るボタンの呼び名（ツールパネルの DB の一覧の見出しと、全 DB の左の欄の見出しで同じ。共通の接続は取り込まない） */
export const CONNECTION_ADD_LABELS = {
  add: "接続を追加",
  import: "プロジェクトから取り込む（.env・docker compose・Prisma・SQLite のファイル）",
  copy: "ほかのプロジェクトの接続を写す",
} as const;

/** 接続の行に添える場所（SQLite はファイル、ほかは ユーザー@ホスト:ポート/DB） */
export function connectionScope(c: Pick<DbConnection, "engine" | "host" | "port" | "database" | "username" | "file_path">): string {
  if (isFileDb(c.engine)) return c.file_path ?? "";
  const host = c.host ? `${c.host}${c.port ? `:${c.port}` : ""}` : "";
  return `${c.username ? `${c.username}@` : ""}${host}${c.database ? `/${c.database}` : ""}`;
}

/**
 * 列の見出しを押したときの並べ替え（その列で 昇順 → 降順 → 並べ替えなし。ほかの列を押したらその列の昇順だけ）。
 * add（⇧ を押しながら）なら今の並べ替えに足す: 入っていない列は後ろに昇順で足し、入っている列は 昇順 → 降順 → 外す（ほかの列は残す）
 */
export function nextSort(sort: DbSort[], column: string, add = false): DbSort[] {
  const current = sort.find((s) => s.column === column);
  if (add) {
    if (!current) return [...sort, { column, desc: false }];
    return current.desc ? sort.filter((s) => s.column !== column) : sort.map((s) => (s.column === column ? { column, desc: true } : s));
  }
  if (!current || sort.length > 1) return [{ column, desc: false }];
  return current.desc ? [] : [{ column, desc: true }];
}

/** テーブルなどの場所を 1 行の名前に（パンくず・タブの説明。DB とスキーマのうち、あるものを「.」でつなぐ） */
export function objectPathLabel(path: DbObjectPath, name?: string): string {
  return [path.database, path.schema, name].filter((v): v is string => Boolean(v)).join(".");
}

const COMPACT = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 });

/** 木に薄く添える、テーブルのおおよその行数（「1.2万行」の形。統計がなければ null） */
export function estimatedRowsLabel(rows: number | null | undefined): string | null {
  if (rows === null || rows === undefined || !Number.isFinite(rows) || rows < 0) return null;
  return `${COMPACT.format(rows)}行`;
}

/** かかった時間の文（小数 1 桁まで。「12.3 ms」「1,204 ms」） */
export const durationLabel = (ms: number) => `${(Math.round(ms * 10) / 10).toLocaleString()} ms`;
