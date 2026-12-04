// 全 DB の左の行の右クリックの、接続のメニュー（ConnectionMenu）の開く先。ツールパネルの DB では DB クライアントが自分を渡す
import type { DbConnection } from "@shared/database/types";
import type { ConnectionMenuActions } from "@/features/database/ui/connection/ConnectionMenu";
import type { DbPrepTarget } from "@/features/database/ui/state/dbClientContext";
import { requestDbClient, type DbClientRequest } from "@/features/database/ui/state/dbClientRequests";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import type { AllDbSelection } from "@/features/database/ui/state/allDbSelection";

/** 全 DB の画面がメニューに渡すもの */
interface AllDbMenuPage {
  /** 接続を選んで右に開く（ほかのプロジェクトへ替えるのを保存していない表の変更でやめたら false） */
  open(s: AllDbSelection): Promise<boolean>;
  /** 接続の登録・編集のダイアログ（null なら新しく作る） */
  edit(projectId: number, connection: DbConnection | null): void;
  /** 準備のコマンドのダイアログ */
  prep(projectId: number, target: DbPrepTarget): void;
}

/**
 * タブで開くもの（SQL・ER 図・手順ノート）は、その接続を選んで右の DB クライアントに開いてから頼む（右がまだ描かれていなければ、頼みは預けて
 * 描いたときに受け取る。やめたら頼まない）。編集・準備のコマンドのダイアログは全 DB の画面で開く（右をほかのプロジェクトへ替えずに済むように）。
 * SQLite のファイルはいつも本体で開く（右の DB クライアントと同じ）
 */
export function allDbMenuActions(projectId: number, page: AllDbMenuPage): ConnectionMenuActions {
  const inClient = (c: DbConnection, request: DbClientRequest) =>
    void page.open({ projectId, connectionId: c.id }).then((opened) => {
      if (opened) requestDbClient(dbSurfaceKey({ kind: "all", projectId }), request);
    });
  return {
    projectId,
    worktreeOf: () => null,
    focus: (c) => void page.open({ projectId, connectionId: c.id }),
    openSql: (c) => inClient(c, { kind: "sql", connection: c }),
    openEr: (c, path, focus) => inClient(c, { kind: "er", connection: c, path, focus }),
    openNote: (c) => inClient(c, { kind: "note", connection: c }),
    editConnection: (c) => page.edit(projectId, c),
    showPrep: (target) => page.prep(projectId, target),
  };
}
