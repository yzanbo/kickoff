// 既存チャットの制限変更: 検証→値が変われば 1 トランザクションで制限とタイムライン通知を保存し、コミット後に SSE で同期する
import { providerCan } from "@shared/ai/providers";
import { restrictionChangeNotice } from "@shared/chat/restrictionNotice";
import type { Chat, ChatRestrictionsBody } from "@shared/chat/types";
import { isCommonProject } from "@shared/projects/kinds";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { requireProject } from "@/foundation/core/http/lookups";
import type { ChatRunner } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

/** サンドボックスをオフにできない AI でオフにしようとしたときの断りの文（execute.ts と共通） */
export const SANDBOX_OFF_UNSUPPORTED = "この AI は、Kickoff からサンドボックスをオフにする設定にまだ対応していません";

/**
 * 既存チャットの制限を変更する（ローカル専用ルートから呼ぶ）。
 * 状態・権限の検証は「変更なし（no-op）」判定より先にすべて済ませる（作業中・アーカイブ済み等への変更要求を 200 で通さないため）。
 * 値が変わるときだけ 1 トランザクションで chats と chat_events(notice) を更新し、コミット後に SSE で同期する
 */
export function updateChatRestrictions(
  deps: { store: Pick<ChatStoreDeps, "db" | "chats" | "events" | "projects">; runner: Pick<ChatRunner, "requireIdle"> },
  chat: Chat,
  body: ChatRestrictionsBody,
): Chat {
  const { store, runner } = deps;
  if (chat.archived_at !== null) throw new Conflict("アーカイブ済みのチャットは制限を変更できません");
  runner.requireIdle(chat.id, "制限を変更");
  const project = requireProject(store, chat.project_id);
  if (isCommonProject(project)) throw new Conflict("共通のチャットでは制限を変更できません");
  if (chat.untracked_only) throw new Conflict("このチャットでは制限を変更できません");
  if (body.sandbox_enabled === false && !providerCan(chat.provider, "sandbox_off")) throw new Invalid(SANDBOX_OFF_UNSUPPORTED);

  const changed: ChatRestrictionsBody = {};
  if (body.sandbox_enabled !== undefined && body.sandbox_enabled !== chat.sandbox_enabled) changed.sandbox_enabled = body.sandbox_enabled;
  if (body.edit_scope_enabled !== undefined && body.edit_scope_enabled !== chat.edit_scope_enabled) changed.edit_scope_enabled = body.edit_scope_enabled;
  if (changed.sandbox_enabled === undefined && changed.edit_scope_enabled === undefined) return chat;

  const message = restrictionChangeNotice(changed);
  const eventId = tx(
    store.db,
    () => {
      store.chats.writeRestrictions(chat.id, changed);
      return store.events.write(chat.id, { type: "notice", message, restrictions_changed: true });
    },
    "immediate",
  );
  const updated = store.chats.get(chat.id)!;
  const event = store.events.get(eventId)!;
  store.chats.publish(updated);
  store.events.publish(chat.id, event);
  return updated;
}
