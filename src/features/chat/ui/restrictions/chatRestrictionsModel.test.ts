import assert from "node:assert/strict";
import { test } from "vitest";
import { confirmDisableRestriction, resolveDraftRestrictions, restrictionButtonView, restrictionDisabledReason, sandboxCheckState } from "./chatRestrictionsModel";

test("restrictionDisabledReason: 優先順どおりに無効理由を返す", () => {
  assert.equal(restrictionDisabledReason({}), null);
  assert.match(restrictionDisabledReason({ loading: true, busy: true }) ?? "", /読み込み中/);
  assert.match(restrictionDisabledReason({ archived: true, busy: true }) ?? "", /アーカイブ/);
  assert.match(restrictionDisabledReason({ busy: true, common: true }) ?? "", /作業中/);
  assert.match(restrictionDisabledReason({ common: true, untrackedOnly: true }) ?? "", /共通/);
  assert.match(restrictionDisabledReason({ untrackedOnly: true }) ?? "", /AI で整える/);
});

test("restrictionButtonView: 両方オンは「制限」、片方でもオフは「制限オフ」と現在値＋理由のツールチップ", () => {
  const on = restrictionButtonView({ sandboxEnabled: true, editScopeEnabled: true, disabledReason: null });
  assert.equal(on.isOff, false);
  assert.equal(on.label, "制限");
  assert.match(on.tip, /コマンドのサンドボックス: オン \/ 編集先の制限: オン$/);

  const off = restrictionButtonView({ sandboxEnabled: false, editScopeEnabled: true, disabledReason: "作業中は制限を変更できません" });
  assert.equal(off.isOff, true);
  assert.equal(off.label, "制限オフ");
  assert.match(off.tip, /コマンドのサンドボックス: オフ.*作業中は制限を変更できません/);
});

test("sandboxCheckState: 未対応 AI はオンのときだけ無効、DB 上オフの既存チャットはオンへ戻して復旧できる", () => {
  const supported = sandboxCheckState({ provider: "claude", effectiveSandbox: true, permissionMode: "default" });
  assert.equal(supported.disabled, false);

  const plan = sandboxCheckState({ provider: "claude", effectiveSandbox: false, permissionMode: "plan" });
  assert.equal(plan.disabled, false);
  assert.match(plan.help, /計画モードの間は一時的にオン/);

  const unsupportedOn = sandboxCheckState({ provider: "cursor", effectiveSandbox: true, permissionMode: "default" });
  assert.equal(unsupportedOn.disabled, true);
  assert.match(unsupportedOn.help, /まだ対応していません/);

  // DB 上オフの既存チャットはチェックを有効のままにしてオンへ戻せる
  const unsupportedOff = sandboxCheckState({ provider: "cursor", effectiveSandbox: false, permissionMode: "default" });
  assert.equal(unsupportedOff.disabled, false);
  assert.match(unsupportedOff.help, /オンに戻すと実行できます/);
});

test("confirmDisableRestriction: オフ確認ダイアログは danger で、既存チャットのみ次の送信から反映を添える", () => {
  const sandboxChat = confirmDisableRestriction("sandbox", false);
  assert.equal(sandboxChat.danger, true);
  assert.equal(sandboxChat.confirmLabel, "オフにする");
  assert.match(sandboxChat.message ?? "", /次の送信から反映されます/);

  const editDraft = confirmDisableRestriction("editScope", true);
  assert.equal(editDraft.danger, true);
  assert.doesNotMatch(editDraft.message ?? "", /次の送信から反映されます/);
});

test("resolveDraftRestrictions: 設定読込中・既定追従・共通・未対応 AI 切替時のペイロード", () => {
  // 読込中
  const loading = resolveDraftRestrictions({ settings: undefined, common: false, provider: "claude", override: {} });
  assert.equal(loading.loaded, false);
  assert.ok(loading.disabledReason !== null);
  assert.deepEqual(loading.payload, {});

  // 共通プロジェクト: 両方オン・ボタン無効・payload 空
  const common = resolveDraftRestrictions({
    settings: { sandbox_enabled_by_default: false, edit_scope_enabled_by_default: false },
    common: true,
    provider: "claude",
    override: { sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(common.sandboxEnabled, true);
  assert.equal(common.editScopeEnabled, true);
  assert.match(common.disabledReason ?? "", /共通/);
  assert.deepEqual(common.payload, {});

  // 片方だけ手動変更: 未変更のもう片方は既定に追従
  const partial = resolveDraftRestrictions({
    settings: { sandbox_enabled_by_default: true, edit_scope_enabled_by_default: false },
    common: false,
    provider: "claude",
    override: { sandbox_enabled: false },
  });
  assert.equal(partial.sandboxEnabled, false);
  assert.equal(partial.editScopeEnabled, false);
  assert.deepEqual(partial.payload, { sandbox_enabled: false });

  // 手動でサンドボックスオフ後に未対応 AI（cursor）へ切替: アプリ既定がオンなら sandbox_enabled は送らず、既定がオフなら true を明示送信
  const switchDefaultOn = resolveDraftRestrictions({
    settings: { sandbox_enabled_by_default: true, edit_scope_enabled_by_default: true },
    common: false,
    provider: "cursor",
    override: { sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(switchDefaultOn.sandboxEnabled, true);
  assert.equal(switchDefaultOn.editScopeEnabled, false);
  assert.deepEqual(switchDefaultOn.payload, { edit_scope_enabled: false });

  const switchDefaultOff = resolveDraftRestrictions({
    settings: { sandbox_enabled_by_default: false, edit_scope_enabled_by_default: true },
    common: false,
    provider: "cursor",
    override: { sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(switchDefaultOff.sandboxEnabled, true);
  assert.equal(switchDefaultOff.editScopeEnabled, false);
  assert.deepEqual(switchDefaultOff.payload, { sandbox_enabled: true, edit_scope_enabled: false });
});
