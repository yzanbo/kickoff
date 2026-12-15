import type { DatabaseSync } from "node:sqlite";
import type { ChatRestrictionsBody } from "@shared/chat/types";
import { bit } from "@/foundation/core/db/common";

/**
 * チャットの制限列（sandbox_enabled・edit_scope_enabled）の書き込みだけを切り出した店。
 * active_at・failure_handling は触らず、知らせも行わない（呼ぶ側が notice の書き込みと 1 つのトランザクションにまとめ、コミット後に知らせる）
 */
export function createChatRestrictions(db: DatabaseSync) {
  return {
    writeRestrictions(id: number, patch: ChatRestrictionsBody): void {
      const sets: string[] = [];
      const params: number[] = [];
      if (patch.sandbox_enabled !== undefined) {
        sets.push("sandbox_enabled = ?");
        params.push(bit(patch.sandbox_enabled));
      }
      if (patch.edit_scope_enabled !== undefined) {
        sets.push("edit_scope_enabled = ?");
        params.push(bit(patch.edit_scope_enabled));
      }
      if (sets.length === 0) return;
      db.prepare(`UPDATE chats SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
    },
  };
}
