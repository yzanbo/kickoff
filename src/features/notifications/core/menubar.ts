// メニューバーの材料（MenubarSnapshot）を作り、変わったときだけ知らせる。メインには画面がないとき（ウィンドウを全部閉じた）も数と一覧が要るので、
// 画面で数える Dock と違い、コアが作ってメインへ渡す（送るのはコアのプロセスの入口 hostRun.ts）
import type { Approval } from "@shared/chat/approvalTypes";
import { approvalIndex, cornerColumnOf, countedColumnOf } from "@shared/chat/stateCounts";
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { MenubarPrefs, MenubarProject, MenubarSnapshot } from "@shared/notifications/menubar";
import { isActiveProject, isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { Bus } from "@/foundation/core/bus";
import type { Clock, TimerHandle } from "@/foundation/core/clock";

/** 知らせが続いたときにまとめる間（作業中は chat の知らせが続くので、1 つごとに一覧を作り直さない） */
export const MENUBAR_SETTLE_MS = 150;

/** 材料が変わりうる知らせ（チャット・回答待ち・プロジェクト・設定。作業の始まり・終わりもチャットの状態の書き換えで chat が届く） */
const WATCHED: ReadonlySet<BusEvent["type"]> = new Set(["chat", "chat_deleted", "approval", "approval_resolved", "project", "project_deleted", "settings"]);

export interface MenubarInput {
  /** アーカイブしていないチャット（子チャット・ノートのチャットも） */
  chats: readonly Chat[];
  approvals: readonly Pick<Approval, "chat_id">[];
  /** すべてのプロジェクト（サイドバーの並び） */
  projects: readonly Project[];
  prefs: MenubarPrefs;
}

/**
 * 材料を作る（純粋）。数えるのは Dock と同じく、アーカイブしていないプロジェクト（共通も）のチャットで、
 * 見出しの状態は stateCounts と同じ決め方 countedColumnOf（失敗は手当てするまで失敗）、隅と右の数は cornerColumnOf（まだ読んでいない失敗は未読）。プロジェクトはサイドバーと同じく共通を先頭にする
 */
export function menubarSnapshotOf(input: MenubarInput): MenubarSnapshot {
  const live = input.projects.filter(isActiveProject);
  const projects: MenubarProject[] = [...live.filter(isCommonProject), ...live.filter((p) => !isCommonProject(p))].map((p) => ({ id: p.id, name: p.name, common: isCommonProject(p) }));
  const ids = new Set(projects.map((p) => p.id));
  const pending = approvalIndex(input.approvals);
  const chats = input.chats.flatMap((chat) => {
    const column = ids.has(chat.project_id) ? countedColumnOf(chat, pending) : null;
    if (!column) return [];
    // タスクは一覧に出すチャットだけ引く（読むと家系とタスクの表を引くので、数えないチャットでは決めない）
    const task = chat.task && { number: chat.task.number, state: chat.task.state };
    return [{ id: chat.id, title: chat.title, task, projectId: chat.project_id, column, corner: cornerColumnOf(chat, pending), activeAt: chat.active_at }];
  });
  return { chats, projects, prefs: { counts: [...input.prefs.counts], order: input.prefs.order } };
}

export interface MenubarSource {
  /** いまの材料（メインが起動直後に引く） */
  snapshot(): MenubarSnapshot;
  /** 材料が変わったら呼ぶ（前に知らせたものと同じなら呼ばない）。外す関数を返す */
  onChange(fn: (snapshot: MenubarSnapshot) => void): () => void;
  close(): void;
}

/** 知らせを見て、MENUBAR_SETTLE_MS まとめてから材料を作り直す。聞き手がいなければ作らない（単体のコア・テストで無駄に読まない） */
export function createMenubarSource(deps: { bus: Bus; clock: Pick<Clock, "setTimeout" | "clearTimeout">; read: () => MenubarInput }): MenubarSource {
  const listeners = new Set<(snapshot: MenubarSnapshot) => void>();
  let timer: TimerHandle | null = null;
  /** 前に知らせた材料（JSON。同じなら知らせない） */
  let last: string | null = null;
  const snapshot = () => menubarSnapshotOf(deps.read());
  const flush = () => {
    timer = null;
    if (listeners.size === 0) return;
    const next = snapshot();
    const text = JSON.stringify(next);
    if (text === last) return;
    last = text;
    for (const fn of listeners) fn(next);
  };
  const unsubscribe = deps.bus.subscribe((e) => {
    if (!WATCHED.has(e.type) || listeners.size === 0 || timer) return;
    timer = deps.clock.setTimeout(flush, MENUBAR_SETTLE_MS);
  });
  return {
    snapshot() {
      const value = snapshot();
      last = JSON.stringify(value);
      return value;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    close() {
      unsubscribe();
      deps.clock.clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}
