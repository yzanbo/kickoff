import { useEffect, useRef, type ReactNode } from "react";
import { providerCan } from "@shared/ai/providers";
import { blockReason } from "@shared/projectTrust/confirm";
import { mcpKey, startHoldOf, stoppedMcpsOf, trustConfirmOf, type TrustInput } from "@shared/projectTrust/found";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { refreshSlashCommands } from "@/features/composer/ui";
import { TrustConfirm } from "./TrustConfirm";
import { chatMcpsStore, foundStore, placeKey, projectTrustStore } from "./trustStores";

/** 信頼の確かめを出す入力欄の場所（プロジェクト・作業場所のワークツリー（null は本体）・送る AI・あるチャットの入力欄ならそのチャット） */
interface TrustPlace {
  projectId: number;
  worktree: string | null;
  provider: ProviderId;
  /** チャットの入力欄（作業が MCP を止めて始めたら、信頼の確かめを「止めて始めました」にする。まだないチャットは省く） */
  chatId?: number;
}

interface TrustGate {
  /** 入力欄の上に置く信頼の確かめ（出さないときは null） */
  confirm: ReactNode;
  /** 送れない理由（入力欄の ComposerSend.blocked に渡す。送れるなら undefined） */
  blocked: string | undefined;
}

/**
 * 入力欄の上の信頼の確かめと送れない理由（チャットの画面・新しいチャット・新しい子チャット・ノートのチャットが入力欄の上に置く）。
 * 信頼と見つけたものが届くまでは出さず、止めない（届く前に送ったものはコアが始めずに止める）
 */
export function useTrustGate(place: TrustPlace): TrustGate {
  const trust = useKeyedStore(projectTrustStore, place.projectId).data;
  const found = useKeyedStore(foundStore, placeKey(place.projectId, place.worktree)).data;
  const stopped = useKeyedStore(chatMcpsStore, place.chatId).data?.stopped;
  const input: TrustInput | null = trust && found ? { trust: trust.trust, found, decisions: trust.mcps, provider: place.provider, stopsEach: providerCan(place.provider, "mcp_stop_each") } : null;
  useCommandsRefresh(place.projectId, input);
  if (!input) return { confirm: null, blocked: undefined };
  const trustConfirm = trustConfirmOf(input, new Set((stopped ?? []).map(mcpKey)));
  const label = PROVIDER_LABELS[place.provider];
  return {
    confirm: trustConfirm && <TrustConfirm projectId={place.projectId} worktree={place.worktree} trustConfirm={trustConfirm} found={input.found} providerLabel={label} />,
    blocked: blockReason(trustConfirm, label),
  };
}

/**
 * 作業場所の設定を読むか・止める MCP（コアが / のコマンドを聞くときの扱いと同じ決まり）が変わったら、入力欄の / のコマンドを取り直す
 * （設定を読まずに聞いた一覧を、信頼した後も使い続けないため。届いた最初の値では取り直さない）
 */
function useCommandsRefresh(projectId: number, input: TrustInput | null): void {
  const scope = input === null ? null : startHoldOf(input) ? "outside" : stoppedMcpsOf(input).map(mcpKey).sort().join("\n");
  const last = useRef(scope);
  useEffect(() => {
    if (scope === null) return;
    if (last.current !== null && last.current !== scope) refreshSlashCommands(projectId);
    last.current = scope;
  }, [projectId, scope]);
}
