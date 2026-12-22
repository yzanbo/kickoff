// tasks の別ウィンドウの種類（URL の項目・中身。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { describePopout } from "@/features/userView/ui";
import { RelatedBarLabel } from "./related/RelatedBarLabel";
import { relatedTitle } from "./related/relatedModel";
import { RelatedTabBarLabel } from "./related/RelatedTabBarLabel";
import { RelatedTabWindowPage } from "./related/RelatedTabWindowPage";
import { RelatedWindowPage } from "./related/RelatedWindowPage";
import { returnToRelated } from "./related/tabWindow";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** タスク関連ウィンドウ（タスクごとに 1 つ。変わりうる名前やパスは入れない: 同じウィンドウだと分からなくなる） */
    taskRelated: { projectId: number; number: number };
    /** タスク関連ウィンドウから外に出したタブ 1 つ（id は外に出すたびに作る。見せているものは入れない: 名前が変わると同じウィンドウだと分からなくなる） */
    taskRelatedTab: { projectId: number; number: number; id: string };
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

export const taskRelatedTabPopout: PopoutKind<"taskRelatedTab"> = {
  kind: "taskRelatedTab",
  fields: { projectId: { kind: "number", param: "project" }, number: "number", id: "string" },
  label: "タスクの関連のタブ",
  BarLabel: RelatedTabBarLabel,
  tabs: true,
  Page: RelatedTabWindowPage,
  dockLabel: () => ({ label: "タスク関連ウィンドウに戻す", tip: "タスク関連ウィンドウのタブに戻して、このウィンドウを閉じる" }),
  returnSelf: returnToRelated,
};

// AI に見せる説明（get_user_view）。表に出ているタブの中身は、欄のペインとして別に出る
export const taskRelatedUserView = describePopout("taskRelated", (r) => ({ kind: "page", label: relatedTitle(r.number, null), project_id: r.projectId }));
export const taskRelatedTabUserView = describePopout("taskRelatedTab", (r) => ({ kind: "page", label: relatedTitle(r.number, null), project_id: r.projectId }));
