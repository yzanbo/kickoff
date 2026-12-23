// 通知の機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi, ChatStoreDeps } from "@/features/chat/core/index";
import type { ProjectsApi, ProjectStore } from "@/features/projects/core/index";
import type { ChatStatus } from "@shared/chat/types";
import type { Notice } from "@shared/foundation/ipc/notifications";
import { NotificationCenter, type DesktopNotify, type NoticeSink, type TurnNote } from "./center";
import { createMenubarSource, type MenubarSource } from "./menubar";
import { notifyToolGroup } from "./tools";
import { viewingRoutes } from "./routes/viewing";
import { ViewingRegistry } from "./viewing";

export type { DesktopNotify, NoticeSink } from "./center";
export type { MenubarSource } from "./menubar";

/** 通知が読む店（chat はあとに作るので、組み立てが呼ばれたときに引く関数を渡す） */
export interface NotificationsDeps {
  chatStore: () => Pick<ChatStoreDeps, "chats" | "events">;
  /** 回答待ちの依頼（メニューバーの回答待ちの数。chat はあとに作るので引く関数） */
  approvals: () => Pick<ChatApi["approvals"], "list">;
  projects: ProjectStore;
  projectGroups: ProjectsApi["groups"];
}

export interface NotificationsApi {
  viewing: ViewingRegistry;
  /** チャットの 1 回の実行が終わった（組み立てが chat の殻の onTurnEnded をつなぐ。最後まで終わった・失敗したら知らせる） */
  turnEnded(chatId: number, status: ChatStatus): void;
  /** 見ているかによらず、この Mac の通知（設定でオンのとき）とスマホのプッシュに知らせる（スマホで頼んだ片付けの結果。github が呼ぶ） */
  announce(notice: Notice): void;
  /** 届け先を足す（スマホのプッシュは devices が足す） */
  addSink(sink: NoticeSink): void;
  /** 作業が終わった通知（この Mac の完了の本文）に添える行の登録先（tasks が人の番・完了・取消へ移したタスクと、ステップ作成で書いたステップを足す。Dock・メニューバーの数には入れない） */
  addTurnNote(note: TurnNote): void;
  /** メニューバーの材料（コアのプロセスの入口がメインへ送る） */
  menubar: MenubarSource;
}

export interface NotificationsEnv {
  /** この Mac の通知を出す関数（Mac のアプリのメインプロセスが渡す。単体のコアにはない。desktop の届け先になる） */
  notify?: DesktopNotify;
}

/** 通知の判断（完了・失敗・回答待ち・CI の失敗を、だれも見ていなければ、登録された届け先へ）と、AI が知らせるツール。止める途中の知らせで通知を出さないよう先に止める */
export function createNotifications(k: Kernel, deps: NotificationsDeps, env: NotificationsEnv): CoreFeature<NotificationsApi> {
  const viewing = new ViewingRegistry();
  const center = new NotificationCenter({ bus: k.bus, store: { get chats() { return deps.chatStore().chats; }, projects: deps.projects, settings: k.settings }, viewing });
  const { notify } = env;
  if (notify) center.addSink({ name: "desktop", deliver: (notice) => notify(notice) });
  const menubar = createMenubarSource({
    bus: k.bus,
    clock: k.clock,
    read: () => {
      const settings = k.settings.get();
      return { chats: deps.chatStore().chats.list(), approvals: deps.approvals().list(), projects: deps.projects.list(), groups: deps.projectGroups.layout(), prefs: { counts: settings.menubar_counts, order: settings.menubar_order } };
    },
  });
  const aiTools = [notifyToolGroup({ store: deps.chatStore, publish: (e) => k.bus.publish(e) })];
  return {
    name: "notifications",
    api: { viewing, turnEnded: (chatId, status) => center.turnEnded(chatId, status), announce: (notice) => center.announce(notice), addSink: (sink) => center.addSink(sink), addTurnNote: (note) => center.addTurnNote(note), menubar },
    routes: [viewingRoutes({ viewing })],
    aiTools,
    stop: () => {
      center.close();
      menubar.close();
    },
    stopPhase: "first",
  };
}
