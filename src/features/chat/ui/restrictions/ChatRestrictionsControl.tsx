import "./ChatRestrictionsControl.css";
import { ChevronDown, Lock, LockOpen } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { chatRestrictions } from "@shared/chat/restrictionNotice";
import type { Chat, ChatRestrictionsBody } from "@shared/chat/types";
import type { PermissionMode, ProviderId } from "@shared/settings/types";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { CheckField } from "@/foundation/ui/kit/Field";
import { Popover } from "@/foundation/ui/kit/Popover";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { cx } from "@/foundation/ui/lib/cx";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { addChat } from "@/features/chat/ui/store/knownChats";
import { confirmDisableRestriction, restrictionButtonView, restrictionDisabledReason, sandboxCheckState } from "./chatRestrictionsModel";

export interface ChatRestrictionsControlProps {
  /** 対象 AI（必ず props で受ける。ChatProviderContext は読まない） */
  provider: ProviderId;
  /** 実効のコマンドのサンドボックス（オン／オフ） */
  sandboxEnabled: boolean;
  /** 実効の編集先の制限（オン／オフ） */
  editScopeEnabled: boolean;
  permissionMode: PermissionMode;
  /** 変更不可の理由（変更できるときは null） */
  disabledReason: string | null;
  /** 下書き画面（送る前）か */
  draft?: boolean;
  /** 保存中か（多重送信を防ぐ） */
  saving?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 連動する RestrictionNotice の data-restriction-notice 値（外側クリック閉じから除外する） */
  noticeId?: string;
  onChange: (patch: ChatRestrictionsBody) => void | Promise<void>;
}

/**
 * 入力欄の下のバーに置く「制限 ▾」／「制限オフ ▾」ボタンとポップオーバー。
 * オフにするときだけ確認ダイアログを出し、開いている最中に変更不可になった場合は自動で閉じる
 */
export function ChatRestrictionsControl({
  provider,
  sandboxEnabled,
  editScopeEnabled,
  permissionMode,
  disabledReason,
  draft = false,
  saving = false,
  open,
  onOpenChange,
  noticeId,
  onChange,
}: ChatRestrictionsControlProps) {
  const anchor = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const [confirming, setConfirming] = useState(false);
  const close = useEffectEvent(() => onOpenChange(false));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ポップオーバーを開いている最中に作業中・アーカイブ済み等の変更不可状態へ移ったら自動で閉じる
  useEffect(() => {
    if (open && disabledReason !== null) close();
  }, [open, disabledReason]);

  const disabled = disabledReason !== null;
  const view = restrictionButtonView({ sandboxEnabled, editScopeEnabled, disabledReason });
  const sandboxState = sandboxCheckState({ provider, effectiveSandbox: sandboxEnabled, permissionMode });
  const latest = useLatest({ disabled, open, sandboxDisabled: sandboxState.disabled, onChange });

  // 再レンダー前の連打による二重確認・二重送信を ref で同期ガードし、確認後に閉じ・アンマウント・変更不可へ移っていたら中断する
  const toggle = (kind: "sandbox" | "editScope", next: boolean) => {
    if (busyRef.current || disabled || saving || confirming) return;
    busyRef.current = true;
    const patch = kind === "sandbox" ? { sandbox_enabled: next } : { edit_scope_enabled: next };
    const run = async () => {
      if (!next) {
        setConfirming(true);
        const ok = await confirm(confirmDisableRestriction(kind, draft)).finally(() => {
          if (mountedRef.current) setConfirming(false);
        });
        if (!ok) return;
        const cur = latest.current;
        if (!mountedRef.current || !cur.open || cur.disabled || (kind === "sandbox" && cur.sandboxDisabled)) return;
        await cur.onChange(patch);
        return;
      }
      await latest.current.onChange(patch);
    };
    return run().finally(() => {
      busyRef.current = false;
    });
  };

  const Icon = view.isOff ? LockOpen : Lock;
  return (
    <div className="option-menu chat-restrictions-menu">
      <span className="chat-restrictions-trigger" data-tip={view.tip}>
        <button
          ref={anchor}
          type="button"
          className={cx("option-button chat-restrictions-button", view.isOff && "is-off", open && "open")}
          aria-label={view.label}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => onOpenChange(!open)}
        >
          <span className="option-icon">
            <Icon size={14} aria-hidden />
          </span>
          <span className="option-label">{view.label}</span>
          <ChevronDown size={14} className="option-chevron" aria-hidden />
        </button>
      </span>
      {open && !disabled && (
        <Popover
          anchor={anchor}
          side="above"
          align="start"
          title="このチャットの制限"
          label="このチャットの制限"
          className="chat-restrictions-popover"
          dismissable={!confirming}
          ignore={noticeId ? `[data-restriction-notice="${noticeId}"]` : undefined}
          onClose={() => onOpenChange(false)}
        >
          <div className="chat-restrictions-body">
            <CheckField
              label="コマンドのサンドボックスを使う"
              help={sandboxState.help}
              checked={sandboxEnabled}
              disabled={saving || confirming || sandboxState.disabled}
              onChange={(next) => void toggle("sandbox", next)}
            />
            <CheckField
              label="編集先の制限を使う"
              help="ファイル編集ツールで作業場所の外を変更するときに確認を求めます。"
              checked={editScopeEnabled}
              disabled={saving || confirming}
              onChange={(next) => void toggle("editScope", next)}
            />
            <p className="chat-restrictions-note">{draft ? "この新しいチャットにだけ適用します（アプリの既定は変わりません）。" : "変更はすぐに保存され、次の送信から反映されます。"}</p>
          </div>
        </Popover>
      )}
    </div>
  );
}

/** 既存チャット向けの制限操作状態（開閉・警告連動 ID・即時保存と失敗通知。chat が未作成なら null を返す） */
export function useChatRestrictionsControl({
  chat,
  common,
  busy,
  permissionMode,
}: {
  chat: Chat | undefined;
  common: boolean;
  busy: boolean;
  permissionMode: PermissionMode;
}) {
  const chatId = chat?.id ?? null;
  const [openState, setOpenState] = useState<{ chatId: number | null; open: boolean }>({ chatId, open: false });
  const open = openState.chatId === chatId ? openState.open : false;
  if (openState.chatId !== chatId) setOpenState({ chatId, open: false });
  const setOpen = (next: boolean) => setOpenState({ chatId, open: next });
  const [saving, setSaving] = useState(false);
  const noticeId = useId();
  if (!chat) return null;
  const effective = chatRestrictions(chat, common);
  const disabledReason = restrictionDisabledReason({
    archived: chat.archived_at !== null,
    busy,
    common,
    untrackedOnly: chat.untracked_only,
  });
  const onChange = (patch: ChatRestrictionsBody) => {
    setSaving(true);
    return chatsApi
      .updateRestrictions(chat.id, patch)
      .then(addChat, reportFailure("制限を変更できませんでした"))
      .finally(() => setSaving(false));
  };
  return {
    effective,
    disabledReason,
    noticeId,
    open,
    openPopover: disabledReason === null ? () => setOpenState((prev) => ({ chatId, open: prev.chatId === chatId ? !prev.open : true })) : undefined,
    barFitKey: `${effective.sandboxEnabled ? 1 : 0}${effective.editScopeEnabled ? 1 : 0}`,
    controlProps: {
      provider: chat.provider,
      sandboxEnabled: effective.sandboxEnabled,
      editScopeEnabled: effective.editScopeEnabled,
      permissionMode,
      disabledReason,
      saving,
      open,
      onOpenChange: setOpen,
      noticeId,
      onChange,
    } satisfies ChatRestrictionsControlProps,
  };
}
