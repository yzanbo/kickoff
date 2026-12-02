// 全 DB の画面の状態と操作（欄の並び・開いている接続・共通の接続を作る窓・2 欄の出し方。欄の中は AllDbSections、右は AllDbDetail。描くのは AllDbPage）
import { useState } from "react";
import type { DbConnection } from "@shared/database/types";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useAllViewProjects, useAllViewSelection } from "@/features/projects/ui";
import { storage } from "@/features/database/ui/storage";
import { requestDbClient } from "@/features/database/ui/state/dbClientRequests";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { allDbSelectedText, parseAllDbSelected, type AllDbSelection } from "@/features/database/ui/state/allDbSelection";
import { confirmLeaveAllDb } from "@/features/database/ui/state/allDbLeave";
import { allDbSections } from "./allDbModel";

/** 右の DB クライアントに要る幅（DB クライアントの中にも接続の一覧と木があるので広め） */
const DETAIL_MIN_WIDTH = 560;

/** 全 DB の画面の状態と操作（AllDbPage が描く） */
export function useAllDbPage() {
  // 共通は上の「共通の接続」の欄に出す（プロジェクトの欄には入らない）
  const { projects, common, byId } = useAllViewProjects();
  const sections = allDbSections(common, projects);
  // しまった・消したプロジェクトのものは開かない
  const [selected, select] = useAllViewSelection(storage.settings.allSelected, { parse: parseAllDbSelected, format: allDbSelectedText }, (s) => byId.has(s.projectId));
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 220, keep: DETAIL_MIN_WIDTH, detailMin: DETAIL_MIN_WIDTH, hasSelection: !!selected });
  /** 接続を作る窓を開いている持ち主（共通のプロジェクト。閉じていれば null） */
  const [adding, setAdding] = useState<number | null>(null);

  /** 接続を開く（右の DB クライアントの左の木でその接続を開く。ほかのプロジェクトへ替えるときは、保存していない表の変更を先に聞く） */
  const open = async (s: AllDbSelection) => {
    if (selected && selected.projectId !== s.projectId && !(await confirmLeaveAllDb("ほかのプロジェクトの DB クライアントに切り替えます。"))) return;
    select(s);
    requestDbClient(dbSurfaceKey({ kind: "all", projectId: s.projectId }), { kind: "focus", connectionId: s.connectionId });
  };

  /** 一覧へ戻る（狭い所。右の DB クライアントを閉じるので、保存していない表の変更を先に聞く） */
  const close = async () => {
    if (await confirmLeaveAllDb("一覧へ戻ります。")) select(null);
  };

  return {
    common,
    projects,
    sections,
    /** 接続の持ち主のプロジェクト（右の見出し。共通も引ける） */
    projectOf: (id: number) => byId.get(id),
    selected,
    open,
    close,
    adding,
    startAdd: (projectId: number) => setAdding(projectId),
    endAdd: () => setAdding(null),
    /** 作った接続をすぐ開く */
    onAdded: (c: DbConnection) => void open({ projectId: c.project_id, connectionId: c.id }),
    layout,
  };
}

export type AllDbPageState = ReturnType<typeof useAllDbPage>;
