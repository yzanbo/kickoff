// 全 DB の画面の状態と操作（欄の並び・開いている接続・接続を足す・写す・取り込む・行の右クリック・2 欄の出し方。欄の中は AllDbSections、右は AllDbDetail。描くのは AllDbPage）
import { useState } from "react";
import type { DbConnection } from "@shared/database/types";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useAllViewProjects, useAllViewSelection } from "@/features/projects/ui";
import { readSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";
import { openConnectionDialog, openCopyConnectionDialog, openImportConnectionDialog } from "@/features/database/ui/connection/connectionDialogs";
import type { DbPrepTarget } from "@/features/database/ui/state/dbClientContext";
import { requestDbClient } from "@/features/database/ui/state/dbClientRequests";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { allDbSelectedText, parseAllDbSelected, type AllDbSelection } from "@/features/database/ui/state/allDbSelection";
import { confirmLeaveAllDb } from "@/features/database/ui/state/allDbLeave";
import { allDbSections } from "./allDbModel";
import { allDbMenuActions } from "./allDbMenu";

/** 右の DB クライアントに要る幅（DB クライアントの中にも選んだ接続の木があるので広め） */
const DETAIL_MIN_WIDTH = 560;

/** 全 DB の画面の状態と操作（AllDbPage が描く） */
export function useAllDbPage() {
  // 共通は上の「共通の接続」の欄に出す（プロジェクトの欄には入らない）
  const { projects, common, byId } = useAllViewProjects();
  const sections = allDbSections(common, projects);
  // しまった・消したプロジェクトのものは開かない
  const [selected, select] = useAllViewSelection(storage.settings.allSelected, { parse: parseAllDbSelected, format: allDbSelectedText }, (s) => byId.has(s.projectId));
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 220, keep: DETAIL_MIN_WIDTH, detailMin: DETAIL_MIN_WIDTH, hasSelection: !!selected });
  /** 開いている準備のコマンドのダイアログ（閉じていれば null） */
  const [prep, setPrep] = useState<{ projectId: number; target: DbPrepTarget } | null>(null);
  /** 行の右クリックの接続のメニュー（持ち主と接続） */
  const menu = useContextMenu<{ projectId: number; connection: DbConnection }>();

  /**
   * 接続を開く（右の DB クライアントの左の木にその接続の中身を出す。ほかのプロジェクトへ替えるときは、保存していない表の変更を先に聞く）。
   * やめたら false
   */
  const open = async (s: AllDbSelection): Promise<boolean> => {
    if (selected && selected.projectId !== s.projectId && !(await confirmLeaveAllDb("ほかのプロジェクトの DB クライアントに切り替えます。"))) return false;
    select(s);
    requestDbClient(dbSurfaceKey({ kind: "all", projectId: s.projectId }), { kind: "focus", connectionId: s.connectionId });
    return true;
  };

  /**
   * 右の DB クライアントで、同じプロジェクトのほかの接続のタブを押したときに、左の選択をその接続へ移す
   * （右は同じ DB クライアントのままなので保存していない変更は聞かず、木を開く頼みも送らない = 隠した一覧は隠したまま）。
   * 右が聞いている間にほかのプロジェクトへ替えていることがあるので、描いたときの値でなく、保存されているいまの選びと比べる
   */
  const follow = (s: AllDbSelection) => {
    if (parseAllDbSelected(readSetting(storage.settings.allSelected))?.projectId === s.projectId) select(s);
  };

  /** 一覧へ戻る（狭い所。右の DB クライアントを閉じるので、保存していない表の変更を先に聞く） */
  const close = async () => {
    if (await confirmLeaveAllDb("一覧へ戻ります。")) select(null);
  };

  /** 作った・写した・取り込んだ接続は、すぐ右に開く */
  const onCreated = (c: DbConnection) => void open({ projectId: c.project_id, connectionId: c.id });
  const add = (projectId: number) => openConnectionDialog({ projectId, connection: null, worktree: null, onSaved: onCreated });

  return {
    common,
    projects,
    sections,
    /** 接続の持ち主のプロジェクト（右の見出し。共通も引ける） */
    projectOf: (id: number) => byId.get(id),
    selected,
    open,
    follow,
    close,
    prep,
    closePrep: () => setPrep(null),
    /** 接続を足す・写す・取り込む（欄の見出し。共通には取り込まない） */
    add,
    copy: (projectId: number) => openCopyConnectionDialog({ projectId, onCopied: onCreated }),
    importFrom: (projectId: number) => openImportConnectionDialog({ projectId, onImported: onCreated }),
    menu,
    /** 行の右クリックのメニューの開く先（タブは右の DB クライアントに開く。編集・準備のダイアログは、右のプロジェクトを替えずに開く） */
    menuActions: (projectId: number) =>
      allDbMenuActions(projectId, {
        open,
        edit: (owner, connection) => (connection ? openConnectionDialog({ projectId: owner, connection, worktree: null }) : add(owner)),
        prep: (owner, target) => setPrep({ projectId: owner, target }),
      }),
    layout,
  };
}

export type AllDbPageState = ReturnType<typeof useAllDbPage>;
