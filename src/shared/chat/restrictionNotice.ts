import type { PermissionMode } from "@shared/settings/types";

/**
 * チャットに効く制限（コマンドのサンドボックス・編集先の制限）。共通のチャット（共通のノートのチャットも）と［AI で整える］のチャットは、
 * チャットの切り替え・アプリの既定によらずどちらもいつも効く（利用者のプロジェクトのコードを直接書かせない・Git 管理外だけを書かせる）。
 * コアの守りと実行・入力欄の知らせ・スマホで同じ判定にする
 */
export function chatRestrictions(
  chat: { sandbox_enabled: boolean; edit_scope_enabled: boolean; untracked_only?: boolean },
  common: boolean,
): { sandboxEnabled: boolean; editScopeEnabled: boolean } {
  const forced = common || Boolean(chat.untracked_only);
  return { sandboxEnabled: chat.sandbox_enabled || forced, editScopeEnabled: chat.edit_scope_enabled || forced };
}

/**
 * 1 回の実行に実際にかける制限（chatRestrictions に、計画モードと［AI で整える］の専用の保護を足したもの）。
 * sandbox: コマンドを砂場にかけるか（計画モードと［AI で整える］は、チャットの値・アプリの既定によらずかける。砂場なしにできない AI は動かさない）。
 * editScope: 書き込み先を絞るか（［AI で整える］は Git で管理していないファイルだけに、もっと狭く絞る）。
 * 実行（execute）・守り（guard の turnParts）・システムプロンプトの行で同じ判定にする
 */
export function turnRestrictions(
  chat: { sandbox_enabled: boolean; edit_scope_enabled: boolean; permission_mode: PermissionMode; untracked_only: boolean },
  common: boolean,
): { sandbox: boolean; editScope: boolean } {
  const { sandboxEnabled, editScopeEnabled } = chatRestrictions(chat, common);
  return { sandbox: sandboxEnabled || chat.permission_mode === "plan", editScope: editScopeEnabled };
}

/** 制限をオフにしたチャットの入力欄に出す文（画面とスマホで同じ内容） */
export function restrictionNotice(sandboxEnabled: boolean | undefined, editScopeEnabled: boolean | undefined, draft = false): string {
  const off = [sandboxEnabled === false ? "コマンドのサンドボックス" : null, editScopeEnabled === false ? "編集先の制限" : null].filter((label): label is string => label !== null);
  if (!off.length) return "";
  return `${draft ? "新しいチャット" : "このチャット"}: ${off.join("・")}は通常時オフです。計画モードなどでは別の制限がかかります。`;
}

/** チャットの途中で制限を変更したときにタイムラインへ残すお知らせの文 */
export function restrictionChangeNotice(changed: { sandbox_enabled?: boolean; edit_scope_enabled?: boolean }): string {
  const parts: string[] = [];
  if (changed.sandbox_enabled !== undefined) parts.push(`コマンドのサンドボックスを${changed.sandbox_enabled ? "オン" : "オフ"}`);
  if (changed.edit_scope_enabled !== undefined) parts.push(`編集先の制限を${changed.edit_scope_enabled ? "オン" : "オフ"}`);
  if (parts.length === 0) return "";
  return `${parts.join("、")}にしました（次の送信から反映されます）`;
}
