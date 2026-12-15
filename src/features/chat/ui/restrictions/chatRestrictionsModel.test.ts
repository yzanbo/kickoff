import assert from "node:assert/strict";
import { test } from "vitest";
import { confirmDisableRestriction, restrictionButtonView, restrictionDisabledReason, sandboxCheckState } from "./chatRestrictionsModel";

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
