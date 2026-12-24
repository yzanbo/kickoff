// git の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { changesRequest, openToolView } from "@/features/projects/ui";
import { ChangesPopoutPage } from "./ChangesPopoutPage";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** 作業場所のコミットしていない変更（focus のファイルの位置へ移る。noDock = 1 なら共通のチャットから開いたのでツールパネルに戻せない） */
    changes: { chatId: number; projectId: number; worktree?: string; noDock?: number; focus?: string };
  }
}

export const changesPopout: PopoutKind<"changes"> = {
  kind: "changes",
  // 移るファイルはいちばん後ろ（同じウィンドウかは focus を除いて見る）
  fields: { chatId: { kind: "number", param: "chat" }, projectId: { kind: "number", param: "project" }, worktree: "string?", noDock: "number?", focus: "string?" },
  keyIgnores: ["focus"],
  takesReopened: true,
  label: "変更",
  Page: ChangesPopoutPage,
  dockLabel: () => ({ label: "ツールパネルに戻す", tip: "メインのウィンドウのツールパネルの変更で開き直して、このウィンドウを閉じる" }),
  canDock: (route) => !route.noDock,
  // 共通のチャット（noDock）以外を、メインのウィンドウのツールパネルの「変更」で開き直す（focus があればそのファイルを選び、なくても作業場所を切り替える）
  dock: (route) => void openToolView(route.projectId, "changes", changesRequest(route.focus, route.worktree)),
};
