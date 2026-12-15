// チャットの制限ボタン・ポップオーバー・確認ダイアログの純粋計算（コンポーネントとテストで共有）
import { providerCan } from "@shared/ai/providers";
import type { PermissionMode, ProviderId } from "@shared/settings/types";
import type { ConfirmOptions } from "@/foundation/ui/kit/ask";

/** 制限ボタンを無効にする理由（変更できるときは null） */
export function restrictionDisabledReason({
  loading = false,
  archived = false,
  busy = false,
  common = false,
  untrackedOnly = false,
}: {
  loading?: boolean;
  archived?: boolean;
  busy?: boolean;
  common?: boolean;
  untrackedOnly?: boolean;
}): string | null {
  if (loading) return "制限の設定を読み込み中です";
  if (archived) return "アーカイブ済みのチャットは制限を変更できません";
  if (busy) return "作業中は制限を変更できません";
  if (common) return "共通のチャットでは、どちらも常にオンです";
  if (untrackedOnly) return "［AI で整える］のチャットでは、どちらも常にオンです";
  return null;
}

/** 制限ボタンの見た目とホバー説明（現在値＋変更できないときは理由も添える） */
export function restrictionButtonView({
  sandboxEnabled,
  editScopeEnabled,
  disabledReason,
}: {
  sandboxEnabled: boolean;
  editScopeEnabled: boolean;
  disabledReason: string | null;
}): { isOff: boolean; label: string; tip: string } {
  const isOff = !sandboxEnabled || !editScopeEnabled;
  const label = isOff ? "制限オフ" : "制限";
  const status = `コマンドのサンドボックス: ${sandboxEnabled ? "オン" : "オフ"} / 編集先の制限: ${editScopeEnabled ? "オン" : "オフ"}`;
  const tip = disabledReason ? `${status}（${disabledReason}）` : status;
  return { isOff, label, tip };
}

/** ポップオーバー内のサンドボックスチェックの可否と補足文（未対応 AI でも DB 上オフの既存チャットはオンに戻して復旧できる） */
export function sandboxCheckState({
  provider,
  effectiveSandbox,
  permissionMode,
}: {
  provider: ProviderId;
  effectiveSandbox: boolean;
  permissionMode: PermissionMode;
}): { disabled: boolean; help: string } {
  const unsupported = !providerCan(provider, "sandbox_off");
  const disabled = unsupported && effectiveSandbox;
  const parts: string[] = [];
  if (unsupported) {
    parts.push(
      effectiveSandbox
        ? "この AI は、Kickoff からサンドボックスをオフにする設定にまだ対応していません。"
        : "この AI はサンドボックスをオフにする設定に未対応です。オンに戻すと実行できます。",
    );
  } else {
    parts.push("AI のコマンドの書き込み先を作業場所・ノートフォルダ・一時フォルダなどに制限します。");
  }
  if (permissionMode === "plan") parts.push("計画モードの間は一時的にオンになります。");
  return { disabled, help: parts.join(" ") };
}

/** 制限をオフにするときだけ出す確認ダイアログの文言 */
export function confirmDisableRestriction(kind: "sandbox" | "editScope", draft: boolean): ConfirmOptions {
  const timing = draft ? "" : "変更は次の送信から反映されます。";
  if (kind === "sandbox") {
    return {
      title: "コマンドのサンドボックスをオフにしますか？",
      message: `AI のコマンドが利用者の権限で作業場所の外にも書ける可能性があります。計画モードと［AI で整える］の保護は維持されます。${timing}`,
      confirmLabel: "オフにする",
      danger: true,
    };
  }
  return {
    title: "編集先の制限をオフにしますか？",
    message: `ファイル編集ツールで作業場所の外を変更するときの確認を外します。コマンドのサンドボックスがオンなら、コマンド経由の制限は残ります。${timing}`,
    confirmLabel: "オフにする",
    danger: true,
  };
}
