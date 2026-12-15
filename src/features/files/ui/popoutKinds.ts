// files の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { fileRequest, openToolView } from "@/features/projects/ui";
import { FilePopoutPage } from "./PopoutFiles";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** 作業場所のファイルの中身（line を目立たせる。noDock = 1 なら共通のチャットから開いたのでツールパネルに戻せない） */
    file: { chatId: number; projectId: number; worktree?: string; path: string; line?: number; noDock?: number };
  }
}

export const filePopout: PopoutKind<"file"> = {
  kind: "file",
  fields: { chatId: { kind: "number", param: "chat" }, projectId: { kind: "number", param: "project" }, worktree: "string?", path: "string", line: "number?", noDock: "number?" },
  label: "ファイル",
  Page: FilePopoutPage,
  dockLabel: () => ({ label: "ツールパネルに戻す", tip: "メインのウィンドウのツールパネルのファイルで開き直して、このウィンドウを閉じる" }),
  canDock: (route) => !route.noDock,
  // 共通のチャット（noDock）以外を、メインのウィンドウのツールパネルの「ファイル」で開き直す
  dock: (route) => void openToolView(route.projectId, "files", fileRequest(route.path, route.worktree ?? null, route.line)),
};
