// 端末（スマホ）から使えるルート。既定は「この Mac だけ」で、取り決めの access と、まだ取り決めに乗せていないルートの表（下の LEGACY_DEVICE_ROUTES）に
// 書いたものだけを端末に開く（新しいルートは、書き足すまで端末からは使えない。開いたルートの一覧は src/app/core/net/__snapshots__/device-routes.txt の記録。
// 届ける知らせの種類は、機能の SSE の表の access から組み立てが作る = ServeHooks.deviceMaySee）
import { TrieRouter } from "hono/router/trie-router";
import type { Method } from "@shared/foundation/contract";
import { routeTable, type Mountable } from "./mount";

/** まだ取り決めに乗せていないルートのうち、端末に開くもの（メソッドとパス。Hono のルートと同じ書き方。機能を取り決めに乗せたら、その行を消す） */
export const LEGACY_DEVICE_ROUTES: readonly (readonly [Method, string])[] = [
  // 添付・ツールの結果の画像
  ["POST", "/api/uploads"],
  ["GET", "/api/uploads/:id"],
  ["GET", "/api/chats/:id/tool-image"],
];

/** 端末に開いたルート 1 本 */
export interface DeviceRoute {
  method: Method;
  path: string;
}

/** 端末に開いたルートの一覧（取り決めの access と、まだ乗せていないルートの表を合わせたもの） */
export function deviceRoutes(routes: readonly Mountable[]): DeviceRoute[] {
  return [
    ...routeTable(routes).flatMap(({ method, path, access }) => (access === "device" ? [{ method, path }] : [])),
    ...LEGACY_DEVICE_ROUTES.map(([method, path]) => ({ method, path })),
  ];
}

/** 端末がそのルートを使えるか（端末に開いていなければ false。HEAD は GET として見る） */
export type DeviceMayUse = (method: string, path: string) => boolean;

/** ルートの一覧から、端末がそのルートを使えるかの判定を作る */
export function deviceAccess(routes: readonly Mountable[]): DeviceMayUse {
  const open = new TrieRouter<true>();
  for (const r of deviceRoutes(routes)) open.add(r.method, r.path, true);
  return (method, path) => open.match(method === "HEAD" ? "GET" : method, path)[0].length > 0;
}
