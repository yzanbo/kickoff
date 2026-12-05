// パネルのタブの中身を AI に説明する拡張点（get_user_view）: タブの種類の持ち主が ui/contributes.ts で userViewTabs.item(describeTab(kind, describe)) を出す。
// 別ウィンドウの中身も、説明を持ち主が決める種類（ノート）は userViewPopouts.item(describePopout(kind, describe)) で出す。
// 説明の形を作る補助（エディタ・ノート）は、パネルのタブと別ウィンドウ・ツールパネルの画面で共通。プロジェクトの画面（DB・GitHub）の中身は持ち主が土台の viewDescribers に出す。
// 「全」の画面（全 GitHub・全 Docker・全変更・全 DB）の右に開いているものは、持ち主が userViewAllViews.item({ id, describe }) で出す
import { USER_VIEW_TEXT_MAX, type UserViewTab } from "@shared/userView/types";
import { definePoint } from "@/foundation/ui/points";
import { describeView, type ViewAt } from "@/foundation/ui/shell/viewDescribers";
import { editorCursorOf, noteSelectionOf } from "./viewDetails";
import type { PanelTab } from "@/features/panel/ui";
import type { PopoutRoute } from "@/foundation/ui/navigation/popout";
import type { AllViewId } from "@/foundation/ui/navigation/router";

declare module "@/foundation/ui/shell/viewDescribers" {
  interface ViewDescriptionMap {
    /** プロジェクトの画面の説明は get_user_view のタブ 1 つの形 */
    userView: UserViewTab;
  }
}

/** 画面の説明（持ち主が viewDescribers に出していなければ、名前の画面） */
export const projectViewTab = (view: string, at: ViewAt, label: string): UserViewTab => describeView(view, at) ?? { kind: "page", label, project_id: at.projectId };

/** 種類のタブ 1 つの説明（kind はタブの種類。中身の型は describeTab で種類に合わせる） */
export interface UserViewTabDescriber {
  kind: PanelTab["kind"];
  describe(tab: PanelTab): UserViewTab;
}

/** タブの説明の拡張点（説明のない種類は、種類の名前の画面（page）として説明する。collect.ts） */
export const userViewTabs = definePoint<UserViewTabDescriber>("userViewTabs", { key: (d) => d.kind });

/** 種類 K のタブの説明を 1 つ作る（登録はしない） */
export const describeTab = <K extends PanelTab["kind"]>(kind: K, describe: (tab: Extract<PanelTab, { kind: K }>) => UserViewTab): UserViewTabDescriber => ({
  kind,
  describe: (tab) => describe(tab as Extract<PanelTab, { kind: K }>),
});

/** 別ウィンドウ 1 つの説明（kind は別ウィンドウの種類） */
export interface UserViewPopoutDescriber {
  kind: PopoutRoute["kind"];
  describe(route: PopoutRoute): UserViewTab;
}

/** 別ウィンドウの説明の拡張点（出ていない種類は collect.ts が説明する） */
export const userViewPopouts = definePoint<UserViewPopoutDescriber>("userViewPopouts", { key: (d) => d.kind });

/** 種類 K の別ウィンドウの説明を 1 つ作る（登録はしない） */
export const describePopout = <K extends PopoutRoute["kind"]>(kind: K, describe: (route: Extract<PopoutRoute, { kind: K }>) => UserViewTab): UserViewPopoutDescriber => ({
  kind,
  describe: (route) => describe(route as Extract<PopoutRoute, { kind: K }>),
});

/** 「全」の画面 1 つの説明（id は「全」の画面の名前。右に開いているものなど、持ち主だけが知る中身。何も開いていなければ null） */
export interface UserViewAllViewDescriber {
  id: AllViewId;
  describe(): UserViewTab | null;
}

/** 「全」の画面の説明の拡張点（出ていない画面・何も開いていない画面は「一覧」として説明する。collect.ts） */
export const userViewAllViews = definePoint<UserViewAllViewDescriber>("userViewAllViews", { key: (d) => d.id });

/** 選んだ文は長ければ切る */
const clip = (s: string | null) => (s !== null && s.length > USER_VIEW_TEXT_MAX ? `${s.slice(0, USER_VIEW_TEXT_MAX)}…` : s);

/** エディタのタブ（カーソルと選んでいる範囲は開いている部品から） */
export function editorView(projectId: number, path: string, worktree: string | null, line: number | undefined): UserViewTab {
  const cursor = editorCursorOf(projectId, path);
  return { kind: "editor", path, worktree, line: cursor?.line ?? line ?? null, selection: cursor?.selection ?? null, project_id: projectId };
}

/** AI に見せないノート（名前と選んでいる文は持たない） */
export const aiHiddenNoteView = (projectId: number): UserViewTab => ({ kind: "ai_hidden_note", project_id: projectId });

/** ノート（選んでいる文は開いている部品から） */
export const noteView = (projectId: number, path: string): UserViewTab => ({ kind: "note", path, selected_text: clip(noteSelectionOf(projectId, path)), project_id: projectId });
