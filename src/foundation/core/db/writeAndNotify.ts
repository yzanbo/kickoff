import type { DatabaseSync } from "node:sqlite";
import type { Bus } from "@/foundation/core/bus";
import { tx } from "./tx";

/** 1 つのトランザクションで書き、確定してから知らせる（途中で失敗したら、書いたものも知らせもなかったことにする）。fn は同期だけ */
export function writeAndNotify<T>(k: { db: DatabaseSync; bus: Bus }, fn: () => T): T {
  return k.bus.hold(() => tx(k.db, fn));
}
