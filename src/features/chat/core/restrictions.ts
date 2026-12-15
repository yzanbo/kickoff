// 既存チャットの制限変更と、チャット作成時の制限指定の検証
import { providerCan } from "@shared/ai/providers";
import { restrictionChangeNotice } from "@shared/chat/restrictionNotice";
import type { Chat, ChatRestrictionsBody } from "@shared/chat/types";
import { DEVICE_FORBIDDEN, DEVICE_FORBIDDEN_MESSAGE } from "@shared/foundation/api/deviceRefusals";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Forbidden, Invalid } from "@/foundation/core/errors";
import type { Caller } from "@/foundation/core/http/caller";
import { requireProject } from "@/foundation/core/http/lookups";
import type { ChatRunner } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

/** サンドボックスをオフにできない AI でオフにしようとしたときの断りの文（execute.ts と共通） */
export const SANDBOX_OFF_UNSUPPORTED = "この AI は、Kickoff からサンドボックスをオフにする設定にまだ対応していません";

/**
 * チャット作成時の制限指定を検証する（新規・子・ノートチャットの作成入口でワークツリー作成や会話引き継ぎの前に呼ぶ）。
 * 両方省かれていれば何もしない（アプリの既定を使う既存経路と互換）。外部端末からの指定は 403、共通でのオフ指定は 409、未対応 AI でのサンドボックスオフは 400
 */
export function assertCreateRestrictions(
  caller: Caller | undefined,
  project: Pick<Project, "kind">,
  providerId: ProviderId,
  input: { sandboxEnabled?: boolean; editScopeEnabled?: boolean },
): void {
  if (input.sandboxEnabled === undefined && input.editScopeEnabled === undefined) return;
  if (caller?.kind === "device") throw new Forbidden(DEVICE_FORBIDDEN_MESSAGE, DEVICE_FORBIDDEN);
  if (isCommonProject(project) && (input.sandboxEnabled === false || input.editScopeEnabled === false)) throw new Conflict("共通のチャットでは制限をオフにできません");
  if (input.sandboxEnabled === false && !providerCan(providerId, "sandbox_off")) throw new Invalid(SANDBOX_OFF_UNSUPPORTED);
}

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
