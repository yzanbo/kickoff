// tasks の別ウィンドウの種類（URL の項目・中身。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { describePopout } from "@/features/userView/ui";
import { RelatedBarLabel } from "./related/RelatedBarLabel";
import { relatedTitle } from "./related/relatedModel";
import { RelatedWindowPage } from "./related/RelatedWindowPage";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** タスク関連ウィンドウ（タスクごとに 1 つ。変わりうる名前やパスは入れない: 同じウィンドウだと分からなくなる） */
    taskRelated: { projectId: number; number: number };
  }
}

export const taskRelatedPopout: PopoutKind<"taskRelated"> = {
  kind: "taskRelated",
  fields: { projectId: { kind: "number", param: "project" }, number: "number" },
  label: "タスクの関連",
  BarLabel: RelatedBarLabel,
  tabs: true,
  Page: RelatedWindowPage,
  // 本体のツールパネルへ移すボタンは出さない（タスクの画面を見続けるために、本体の外に置くウィンドウなので）
  canDock: () => false,
};

// AI に見せる説明（get_user_view）。表に出ているタブの中身は、欄のペインとして別に出る
export const taskRelatedUserView = describePopout("taskRelated", (r) => ({ kind: "page", label: relatedTitle(r.number, null), project_id: r.projectId }));
