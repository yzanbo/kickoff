// DB クライアントの中の部品（木・テーブルのタブ・SQL のタブ）に、置き場所・作業場所・タブの開き方を渡す文脈
import { createContext, useContext } from "react";
import type { DbConnection, DbObjectKind, DbObjectPath, DbRowFilter } from "@shared/database/types";

export interface DbClientActions {
  projectId: number;
  /** 置き場所の保存のキー（dbSurfaceKey。タブ・木の開き具合・書きかけの SQL を置き場所ごとに覚える） */
  surfaceKey: string;
  /** 表の変更を出す未保存の登録簿の置き場所の名前（入れ物が離れる前に聞く） */
  unsavedSurface: string;
  /** DB クライアントの幅が狭い（720px 未満。テーブルの表示の切り替えはアイコンだけ・行の詳細は下に重ねる。左の一覧を重ねるかは client/narrowModel.ts） */
  narrow: boolean;
  /** その接続を開く作業場所（SQLite のファイルをワークツリーで開く。本体を選び直した接続は null） */
  worktreeOf(connectionId: number): string | null;
  /** ワークツリーにファイルがない接続を、本体のファイルで開き直す */
  openMain(connectionId: number): void;
  /** テーブルのタブを開く（filter を渡せばその絞り込みで。外部キーで移るとき。preview なら仮のタブ（木で 1 回押したとき）） */
  openTable(connection: DbConnection, path: DbObjectPath, name: string, object: DbObjectKind, filter?: DbRowFilter, preview?: boolean): void;
  /** 新しい SQL のタブを開く（sql を渡せば、入力欄にそれを書いて） */
  openSql(connection: DbConnection, sql?: string): void;
  /** SQL のタブで流す接続を替える（いまの接続がコミットしていなければ先に聞き、やめたら替えない） */
  switchSqlConnection(tabKey: string, connection: DbConnection): Promise<void>;
  /** ER 図のタブを開く（focus があればそのテーブルのまわりだけ） */
  openEr(connection: DbConnection, path: DbObjectPath, focus: string | null): void;
  /** 接続の登録・編集のダイアログ（null なら新しく作る） */
  editConnection(connection: DbConnection | null): void;
  /** 接続の手順ノートをタブで開く（なければ作ってから） */
  openNote(connection: DbConnection): void;
  /** つながらないときの案内を出す */
  showFailure(failure: DbFailure): void;
  /** つなぐ前の準備のダイアログを出す（retry: 済んだら開いていた階層を読み直す） */
  showPrep(target: DbPrepTarget): void;
}

export interface DbPrepTarget {
  connection: DbConnection;
  retry?: () => void;
}

/** つながらなかった接続と失敗の文（retry: 開いていた階層を読み直す。案内の「つなぎ直す」） */
export interface DbFailure {
  connection: DbConnection;
  error: string;
  retry?: () => void;
}

export const DbClientContext = createContext<DbClientActions | null>(null);

export function useDbClient(): DbClientActions {
  const value = useContext(DbClientContext);
  if (!value) throw new Error("DB クライアントの中で使ってください");
  return value;
}
