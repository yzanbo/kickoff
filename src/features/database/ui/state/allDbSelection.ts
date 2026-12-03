// 全 DB の画面の行き先と、開いている接続の覚え方（画面の部品は allDb/。共通のチャットの AI の SQL を全 DB で開く ai/openSqlInChat.ts も読むので、ここに置く）
import type { Route } from "@/foundation/ui/navigation/router";

/** 全 DB の画面（URL は #/db） */
export const ALL_DB_ROUTE = { name: "allView", id: "db" } as const satisfies Route;

/** 全 DB の画面か */
export const isAllDbRoute = (route: Route): boolean => route.name === "allView" && route.id === ALL_DB_ROUTE.id;

/** 開いている接続（右の DB クライアントはこのプロジェクトのものとして開く） */
export interface AllDbSelection {
  projectId: number;
  connectionId: number;
}

/** 保存した開いている接続（「プロジェクト:接続」）を読む（読めなければ null） */
export function parseAllDbSelected(text: string): AllDbSelection | null {
  const m = /^(\d+):(\d+)$/.exec(text);
  return m ? { projectId: Number(m[1]), connectionId: Number(m[2]) } : null;
}

/** 開いている接続を保存の形にする */
export const allDbSelectedText = (s: AllDbSelection): string => `${s.projectId}:${s.connectionId}`;

/** その接続を開いているか */
export const isSelectedConnection = (s: AllDbSelection | null, projectId: number, connectionId: number): boolean => !!s && s.projectId === projectId && s.connectionId === connectionId;
