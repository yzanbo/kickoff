import type { DatabaseSync } from "node:sqlite";
import type { Bus } from "@/foundation/core/bus";
import { tx } from "./tx";

/** 1 つのトランザクションで書き、確定してから知らせる（途中で失敗したら、書いたものも知らせもなかったことにする）。fn は同期だけ。committed は、確定した直後・知らせる前に呼ぶ（DB に書いた値を持つメモリを、待ちを挟まずにそろえる） */
export function writeAndNotify<T>(k: { db: DatabaseSync; bus: Bus }, fn: () => T, committed?: () => void): T {
  return k.bus.hold(() => {
    const written = tx(k.db, fn);
    committed?.();
    return written;
  });
}
