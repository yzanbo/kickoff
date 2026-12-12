// プロジェクトの画面の表（拡張点 projectViews）: ボード・チャット・ファイル・検索・変更・履歴・ノート・タスク・DB・Docker・GitHub・CI・ゴミ箱・ブラウザ。
// 持ち主の機能が ui/contributes.ts で登録し、真ん中の画面（ProjectPage と見出しの切り替え ProjectViewSwitch）・ツールパネル・チャットの右の欄が同じ表を引く
import type { LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import type { Project } from "@shared/projects/types";
import { definePoint } from "@/foundation/ui/points";
import type { PopoutRoute } from "@/foundation/ui/navigation/popout";
import type { FileTarget, ReopenRoute } from "@/foundation/ui/navigation/router";
import type { PanelFrame } from "@/features/panel/ui";
import { shownInCommon } from "@/features/settings/ui";
import type { TabGroup } from "./toolPanel/toolBarOrder";
import type { CommitTarget, ToolViewOpenRequest } from "./toolPanel/toolViewRequest";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";

/** 画面を置く場所（真ん中 = ボード・チャット・ツールパネル・チャットの右の欄） */
export type ProjectViewPlace = "center" | "toolPanel" | "chatSide";

/** タブの列のまとまり（同じまとまりは薄い地でつなぎ、外へはまとまりごと動かす） */
export const PROJECT_VIEW_GROUPS = ["work", "code", "notes", "tasks", "db", "docker", "github", "ci", "trash", "browser"] as const;
export type ProjectViewGroup = (typeof PROJECT_VIEW_GROUPS)[number];
export const PROJECT_VIEW_GROUP_LABELS: Record<ProjectViewGroup, string> = {
  work: "チャット",
  code: "コード",
  notes: "ノート",
  tasks: "タスク",
  db: "DB",
  docker: "Docker",
  github: "GitHub",
  ci: "CI",
  trash: "ゴミ箱",
  browser: "ブラウザ",
};

/** 画面を描くときに渡すもの */
export interface ProjectViewContext {
  /** 出しているプロジェクト（切り替えた直後は、届くまで前のプロジェクト） */
  project: Project;
  place: ProjectViewPlace;
  /** 描く画面の名前（いくつかの画面が同じ Page を使うとき、どれかを見分ける。同じ Page なら画面を替えても作り直さない） */
  view: string;
  /** 見ている作業場所（null = 本体） */
  worktree: string | null;
  setWorktree(path: string | null): void;
  /** 別のプロジェクトを読み込んでいる途中（URL で来たチャットを渡さない） */
  stale: boolean;
  /** 真ん中のチャットの URL（チャットだけ） */
  focus?: ReopenRoute;
  /**
   * ツールパネル（とその別ウィンドウ・画面だけの別ウィンドウ）で開くよう頼まれた 1 件（どの種類も。1 回だけ。上の機能が足した種類はこれで受け、開いたら takeRequest を呼ぶ）。
   * 作業場所に付く画面には、頼みのものがある作業場所に切り替わってから渡す
   */
  request?: ToolViewOpenRequest;
  /** ツールパネルで開くよう頼まれたファイル・ノート（1 回だけ。ノートの projectId はノートのプロジェクト、area は notes の置き場の名前） */
  openFile?: FileTarget;
  openNote?: { projectId: number; area: string; path: string; line?: number };
  /** ツールパネルの履歴で選ぶよう頼まれたコミット（1 回だけ） */
  openCommit?: CommitTarget;
  /** ツールパネルのノートの画面で、新しいノートを作るよう頼まれた（1 回だけ） */
  newNote?: boolean;
  /** 頼まれた 1 件を開いた・新しいノートの頼みを受け取ったら呼ぶ（ツールパネルの頼みを片付ける） */
  takeRequest?(): void;
  /** チャットの右の欄のとき、どのチャットの右の欄か */
  chatId?: number;
  /** ツールパネルの画面を、その画面だけの別ウィンドウに出している（place は toolPanel のまま。開いたタブなどはメインのツールパネルと別に覚える = viewWindowScope） */
  windowed?: boolean;
  /** 利用者に見せているか（閉じたツールパネル・裏のタブの中は false。⌘K の「いま見ているもの」と開いたことを覚えるのに使う。省けば見せている） */
  visible?: boolean;
  /** 欄の殻から渡すもの（ツールパネルの横幅いっぱいの切り替え） */
  frame?: PanelFrame;
}

/** チャットの右の欄のタブにするときの違い（places に chatSide がある画面。AI の open_sql の DB と、前に開いて残っているタブ） */
export interface ProjectViewChatSide {
  /** タブに乗せたときの説明（where はタブの作業場所の呼び名「本体」「ワークツリー x」。なければ「プロジェクトの「名前」（where から）」） */
  hint?(where: string): string;
  /** 余白と枠の包み（.project-content）なしで、欄の幅いっぱいに置く */
  bare?: boolean;
  /** 別ウィンドウで開く行き先とウィンドウの名前 */
  popout?(at: { chatId: number; projectId: number; worktree?: string }, where: string): { route: PopoutRoute; title: string };
}

/** ツールバーのアイコンの数（バッジ）を読む hook に渡すもの */
export interface ProjectViewBadgeProps {
  projectId: number;
  /** ツールパネルが見ている作業場所（null = 本体） */
  worktree: string | null;
}

/** ツールバーのアイコンの数 */
export interface ProjectViewBadge {
  /** 数の説明（0 件なら null。アイコンの名前と乗せたときの説明に添える） */
  label: string | null;
  /** 取り直している最中（数の代わりに回る印） */
  refreshing: boolean;
  /** アイコンの右上に重ねる数 */
  node: ReactNode;
}

export interface ProjectViewDef {
  /** URL の画面の名前・ツールパネルの中身の値（"board"・"files"…） */
  id: string;
  label: string;
  /** 探すときのほかの言い方（読み・英語。⌘K と AI の探すツール。名前と一緒に @shared/<機能>/viewNames.ts に置く） */
  words?: readonly string[];
  /** 乗せたときの名前（label より長く言うとき） */
  tip?: string;
  icon: LucideIcon;
  group: ProjectViewGroup;
  /** 初めの並び */
  order: number;
  /** この Mac のアプリの中だけ（ブラウザ・スマホからは出さない） */
  desktopOnly?: boolean;
  /**
   * 共通の画面にも出す（ボード・チャット・ノート・ゴミ箱・ブラウザ）。付けない画面は共通では出さない
   * （共通の作業フォルダは AI の作業用で利用者に見せず、Git・DB・Docker・GitHub・CI も共通にはない）
   */
  common?: boolean;
  places: readonly ProjectViewPlace[];
  /** 作業場所に付く（WorkplaceProvider で包む。チャットの右の欄では作業場所を移したら付け替える） */
  followsWorkplace?: boolean;
  /** ツールパネルで、ほかの中身を見ている間も隠して置く（ブラウザのページ・ログインの状態・書きかけを保つ）。ツールバーではいつも先頭 */
  keepAlive?: boolean;
  chatSide?: ProjectViewChatSide;
  /** 中身（作業場所・プロジェクトで作り直すなら、返す要素に key を付ける） */
  Page: ComponentType<ProjectViewContext>;
  /** ツールバーのアイコンの数（hook。描くアイコンごとに 1 回呼ぶ） */
  useBadge?(props: ProjectViewBadgeProps): ProjectViewBadge;
  /**
   * この画面をツールパネルに開く、ほかの操作（キーの登録の一覧の id。検索の ⌘⇧F）。ツールバーのアイコンが開くときは、開く・閉じるの項目に
   * キーがなければ、こちらのキーを説明と読み上げに添える（閉じるときは添えない。この操作は開くだけで閉じないため）
   */
  openCommand?: string;
}

export const projectViews = definePoint<ProjectViewDef>("projectViews", { key: (v) => v.id, order: (a, b) => a.order - b.order });

/**
 * このウィンドウ・このプロジェクトで出せる画面か（この Mac のアプリの外では desktopOnly を、共通では common を付けていない画面を出さない）。
 * 画面を並べる所（真ん中の切り替え・ツールパネル・チャットの右の欄）はどこもこれで絞る
 */
export const canShowProjectView = (v: ProjectViewDef, common: boolean): boolean => (!v.desktopOnly || inDesktopApp()) && shownInCommon(v, common);

/** その置き場所で出せる画面（canShowProjectView で絞る。common: 共通の画面か） */
export const availableProjectViews = (place: ProjectViewPlace, common: boolean): ProjectViewDef[] =>
  projectViews.items().filter((v) => v.places.includes(place) && canShowProjectView(v, common));

export const projectViewOf = (id: string): ProjectViewDef | undefined => projectViews.items().find((v) => v.id === id);

/** 並べ替えのまとまり（ツールバー。tab は画面の名前） */
export interface ProjectViewTabGroup extends TabGroup<ProjectViewTab> {
  label: string;
}
export interface ProjectViewTab {
  tab: string;
  def: ProjectViewDef;
}

/** 画面をまとまりごとに（初めの並び） */
export function projectViewGroups(views: readonly ProjectViewDef[]): ProjectViewTabGroup[] {
  const groups: ProjectViewTabGroup[] = [];
  for (const def of views) {
    const last = groups.at(-1);
    if (last?.key === def.group) (last.tabs as ProjectViewTab[]).push({ tab: def.id, def });
    else groups.push({ key: def.group, label: PROJECT_VIEW_GROUP_LABELS[def.group], tabs: [{ tab: def.id, def }] });
  }
  return groups;
}

/**
 * ツールバーの並べ替えの全体（ツールパネルに置ける画面のまとまり。いつも先頭のブラウザ = keepAlive は並べ替えない）。
 * 共通でも絞らない（共通で並べ替えても、ふつうのプロジェクトのツールバーの並びとして覚える）
 */
export const toolBarOrderGroups = (): ProjectViewTabGroup[] => projectViewGroups(availableProjectViews("toolPanel", false).filter((v) => !v.keepAlive));

/** URL の画面の名前から出す画面（知らない名前・この Mac のアプリの外の desktopOnly・共通で出さない画面はボード = 初めの画面） */
export function resolveProjectView(id: string, common: boolean): ProjectViewDef | undefined {
  const views = availableProjectViews("center", common);
  return views.find((v) => v.id === id) ?? views[0];
}
