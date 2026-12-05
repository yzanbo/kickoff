import { resolveChatOptions } from "@shared/ai/chatOptions";
import type { ChatOptions, ProviderId } from "@shared/settings/types";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { useProjectAiDefaults } from "@/features/ai/ui/stores/projectAiDefaults";

/** そのプロジェクト・AI のチャットの既定（アプリのその AI の既定にプロジェクトの既定を重ねたもの。設定がまだ届いていなければ null） */
export function useChatDefaults(projectId: number | undefined, provider: ProviderId): ChatOptions | null {
  const settings = useAppSettings().data;
  const { data: projectDefaults } = useProjectAiDefaults(projectId);
  return settings ? resolveChatOptions(settings, provider, projectDefaults) : null;
}
