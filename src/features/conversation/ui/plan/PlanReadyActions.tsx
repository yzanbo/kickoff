import { FileText, Play } from "lucide-react";
import { providerCan } from "@shared/ai/providers";
import { PLAN_PROCEED_PROMPT } from "@shared/chat/prompts";
import { PERMISSION_LABELS } from "@shared/settings/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import { useChatDefaults } from "@/features/ai/ui";
import type { Chat } from "@shared/chat/types";
import { useKnownChat, useTimelineBusy } from "@/features/chat/ui";
import { useRewindActions } from "@/features/conversation/ui/rewindContext";
import { modeAfterPlan } from "./planReady";
import { planReady } from "./selectors";

/**
 * 計画モードの作業の終わりの行の下に出す操作（計画の承認のカードがない AI だけ。いちばん新しい作業で計画を提示し、チャットがまだ計画のみのとき）:
 * 計画の文書を既定のアプリで開く・この計画で進める（モードをチャットの既定に戻して「進めてください」を送る）。チャットの画面の外では出さない
 */
export function PlanReadyActions({ chatId, resultId }: { chatId: number; resultId: number }) {
  const chat = useKnownChat(chatId);
  const busy = useTimelineBusy();
  const ready = planReady.useFor(chatId);
  if (!chat || busy || ready?.resultId !== resultId) return null;
  if (chat.permission_mode !== "plan" || providerCan(chat.provider, "plan_approval")) return null;
  return <PlanReadyButtons chat={chat} planFile={ready.planFile} />;
}

/** 計画で進められる作業の終わりの行にだけ描くボタン（チャットの既定は、作業の終わりの行ごとに読まないようにここで読む） */
function PlanReadyButtons({ chat, planFile }: { chat: Chat; planFile: string | null }) {
  const actions = useRewindActions();
  const defaults = useChatDefaults(chat.project_id, chat.provider);
  if (!actions) return null;
  const mode = modeAfterPlan(defaults?.permission_mode ?? "default");
  return (
    <div className="turn-retry" role="group" aria-label="計画で進める">
      {planFile && canOpenExternal() && (
        <button type="button" className="btn" title={`${planFile} を既定のアプリで開きます`} onClick={() => void openExternal({ kind: "path", path: planFile }).catch(reportFailure("計画の文書を開けませんでした"))}>
          <FileText size={12} aria-hidden />
          計画の文書を開く
        </button>
      )}
      <button type="button" className="btn" title={`権限モードを「${PERMISSION_LABELS[mode]}」に戻して「${PLAN_PROCEED_PROMPT}」を送ります（チャット欄のモードも変わります）`} onClick={() => actions.proceedPlan(mode)}>
        <Play size={12} aria-hidden />
        この計画で進める
      </button>
    </div>
  );
}
