import { useId, useState } from "react";
import type { ChatRestrictionsBody } from "@shared/chat/types";
import type { PermissionMode, ProviderId } from "@shared/settings/types";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import type { ChatRestrictionsControlProps } from "./ChatRestrictionsControl";
import { resolveDraftRestrictions } from "./chatRestrictionsModel";

/** 下書き画面（新規チャット・新規子チャット・未作成ノートチャット）の制限選択状態 */
export interface DraftRestrictionsState {
  provider: ProviderId;
  loaded: boolean;
  sandboxEnabled: boolean;
  editScopeEnabled: boolean;
  disabledReason: string | null;
  /** 作成 API の本文へそのまま展開できるペイロード */
  payload: ChatRestrictionsBody;
  barFitKey: string;
  set: (patch: ChatRestrictionsBody) => void;
  reset: () => void;
}

/**
 * 下書き画面の制限選択を保持するフック。
 * 手動で変えた項目だけを保持し、未変更はアプリ既定へ追従する。resetKey（ノート切替時の projectId:path 等）が変わったらレンダー中に同期リセットする
 */
export function useDraftRestrictions({
  common,
  provider,
  resetKey,
}: {
  common: boolean;
  provider: ProviderId;
  resetKey?: string;
}): DraftRestrictionsState {
  const settings = useAppSettings().data;
  const [state, setState] = useState<{ key: string | undefined; override: ChatRestrictionsBody }>({ key: resetKey, override: {} });
  const override = state.key === resetKey ? state.override : {};
  if (state.key !== resetKey) setState({ key: resetKey, override: {} });

  const resolved = resolveDraftRestrictions({ settings, common, provider, override });
  const set = (patch: ChatRestrictionsBody) =>
    setState((prev) => ({ key: resetKey, override: { ...(prev.key === resetKey ? prev.override : {}), ...patch } }));
  const reset = () => setState({ key: resetKey, override: {} });

  return {
    provider,
    ...resolved,
    barFitKey: `${resolved.sandboxEnabled ? 1 : 0}${resolved.editScopeEnabled ? 1 : 0}`,
    set,
    reset,
  };
}

/**
 * 下書き用の制限ポップオーバー開閉状態（各入力欄ローカルに持つ）。
 * ノートチャット開始前とノート下の簡易入力欄で DraftRestrictionsState だけを共有し、open と noticeId は分離することで inert による即クローズ競合を防ぐ
 */
export function useDraftRestrictionsPopover(draft: DraftRestrictionsState, permissionMode: PermissionMode, allowNoticeOpen = true) {
  const [open, setOpen] = useState(false);
  const noticeId = useId();
  const canOpen = allowNoticeOpen && draft.disabledReason === null;
  return {
    noticeId,
    openPopover: canOpen ? () => setOpen((o) => !o) : undefined,
    controlProps: {
      provider: draft.provider,
      sandboxEnabled: draft.sandboxEnabled,
      editScopeEnabled: draft.editScopeEnabled,
      permissionMode,
      disabledReason: draft.disabledReason,
      draft: true,
      open,
      onOpenChange: setOpen,
      noticeId,
      onChange: draft.set,
    } satisfies ChatRestrictionsControlProps,
  };
}
