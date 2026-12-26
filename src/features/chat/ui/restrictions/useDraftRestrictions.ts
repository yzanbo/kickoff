import { useId, useState } from "react";
import type { ChatRestrictionsBody } from "@shared/chat/types";
import type { PermissionMode, ProviderId } from "@shared/settings/types";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import type { ChatRestrictionsControlProps } from "./ChatRestrictionsControl";
import { resolveDraftRestrictions } from "./chatRestrictionsModel";

/** 下書き画面（新規チャット・新規子チャット・未作成ノートチャット）の制限選択状態 */
export interface DraftRestrictionsState {
  provider: ProviderId;
  /** 対象が切り替わったときに選択とポップオーバー開閉を同期リセットするためのキー（ノート切替時の projectId:path 等） */
  resetKey?: string;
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
  restored,
}: {
  common: boolean;
  provider: ProviderId;
  resetKey?: string;
  /** 送って取りやめた新しいチャットの、前の選択（ここから始める） */
  restored?: ChatRestrictionsBody;
}): DraftRestrictionsState {
  const settings = useAppSettings().data;
  const [state, setState] = useState<{ key: string | undefined; override: ChatRestrictionsBody }>({ key: resetKey, override: restored ?? {} });
  const override = state.key === resetKey ? state.override : {};
  if (state.key !== resetKey) setState({ key: resetKey, override: {} });

  const resolved = resolveDraftRestrictions({ settings, common, provider, override });
  const set = (patch: ChatRestrictionsBody) =>
    setState((prev) => ({ key: resetKey, override: { ...(prev.key === resetKey ? prev.override : {}), ...patch } }));
  const reset = () => setState({ key: resetKey, override: {} });

  return {
    provider,
    resetKey,
    ...resolved,
    barFitKey: `${resolved.sandboxEnabled ? 1 : 0}${resolved.editScopeEnabled ? 1 : 0}`,
    set,
    reset,
  };
}

/**
 * 下書き用の制限ポップオーバー開閉状態（各入力欄ローカルに持つ）。
 * ノートチャット開始前とノート下の簡易入力欄で DraftRestrictionsState だけを共有し、open と noticeId は分離することで inert による即クローズ競合を防ぐ。
 * draft.resetKey が変わったらポップオーバーも同期で閉じる（未作成ノート間の切替で開きっぱなしにならないようにする）
 */
export function useDraftRestrictionsPopover(draft: DraftRestrictionsState, permissionMode: PermissionMode, allowNoticeOpen = true) {
  const [state, setState] = useState<{ key: string | undefined; open: boolean }>({ key: draft.resetKey, open: false });
  const open = state.key === draft.resetKey ? state.open : false;
  // 対象が替わった・変えられなくなったら閉じる（隠すだけだと、変えられるように戻ったとき勝手に開き直す）
  if (state.key !== draft.resetKey || (open && draft.disabledReason !== null)) setState({ key: draft.resetKey, open: false });
  const setOpen = (next: boolean) => setState({ key: draft.resetKey, open: next });
  const noticeId = useId();
  const canOpen = allowNoticeOpen && draft.disabledReason === null;
  return {
    noticeId,
    openPopover: canOpen ? () => setState((prev) => ({ key: draft.resetKey, open: prev.key === draft.resetKey ? !prev.open : true })) : undefined,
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
