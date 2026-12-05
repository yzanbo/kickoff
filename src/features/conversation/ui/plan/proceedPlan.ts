import { PLAN_PROCEED_PROMPT } from "@shared/chat/prompts";
import type { PermissionMode } from "@shared/settings/types";
import { turnsApi } from "@/features/chat/ui";
import { reportFailure } from "@/foundation/ui/kit/ask";
import type { ChatOptionsState } from "@/features/ai/ui";

/** 計画モードを戻して「進めてください」を送る（チャット欄のモードも同じに変え、そのあとの送信も戻したモードのまま） */
export function proceedWithPlan(chatId: number, options: ChatOptionsState, mode: PermissionMode): void {
  options.setPermission(mode);
  void turnsApi.sendMessage(chatId, { text: PLAN_PROCEED_PROMPT, options: { ...options.options, permission_mode: mode }, attachments: [] }).catch(reportFailure("計画で進めるよう送れませんでした"));
}
