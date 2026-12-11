import "./OverageBadge.css";
import { useEffect, useRef } from "react";
import { CODEX_CREDIT_STATE_HINTS, codexCreditStateOf, OVERAGE_STATE_HINTS, overageStateOf, type OverageState } from "@shared/ai/overage";
import type { PayAsYouGo } from "@shared/ai/usage";
import { showToast } from "@/foundation/ui/kit/toast";

/** ステータスバーのチップの横に出す短い文（オフ・不明は出さない。課金されないか分からないだけなので、詳細で伝える） */
const CLAUDE_BADGE: Partial<Record<OverageState, string>> = { in_use: "超過分で課金中", on: "追加枠オン" };
const CODEX_BADGE: Partial<Record<OverageState, string>> = { in_use: "クレジット使用中", on: "クレジットあり" };

/**
 * ステータスバーの AI のチップの横の、プランの上限を超えたあとの支払いの印。いま払って動いていれば赤く（Claude「超過分で課金中」・Codex「クレジット使用中」）、
 * 上限を超えると払うことになるなら枠線だけ（「追加枠オン」・「クレジットあり」）。意図せず課金していないかを一目で分かるように
 */
function Badge({ state, text, hint }: { state: OverageState; text: string | undefined; hint: string }) {
  if (!text) return null;
  return (
    <span className="status-bar-usage-overage tag" data-look="outline" data-state={state} title={hint}>
      {text}
    </span>
  );
}

/** Claude の超過分（追加の使用枠）の印 */
export function OverageBadge({ pay }: { pay: PayAsYouGo | null | undefined }) {
  const state = overageStateOf(pay);
  return <Badge state={state} text={CLAUDE_BADGE[state]} hint={OVERAGE_STATE_HINTS[state]} />;
}

/** Codex のクレジットの印 */
export function CodexCreditsBadge({ pay }: { pay: PayAsYouGo | null | undefined }) {
  const state = codexCreditStateOf(pay);
  return <Badge state={state} text={CODEX_BADGE[state]} hint={CODEX_CREDIT_STATE_HINTS[state]} />;
}

/**
 * 払って動き始めたら（それまでは払っていなかった）、画面の下に知らせる。開いたときにもう払っていたら知らせない（ステータスバーの印で分かる）。
 * Claude は超過分で動いているか、Codex はクレジットの残りが減ったか
 */
export function useOverageToast(plan: PayAsYouGo | null | undefined, credits: PayAsYouGo | null | undefined) {
  useStartToast(plan?.checked_at ? plan.spending !== null : null, `Claude: ${OVERAGE_STATE_HINTS.in_use}`);
  useStartToast(credits ? credits.spending !== null : null, `Codex: ${CODEX_CREDIT_STATE_HINTS.in_use}`);
}

/** active が false から true に変わったら知らせる（null = まだ分からないは、前の値として覚えない） */
function useStartToast(active: boolean | null, message: string) {
  const previous = useRef(active);
  useEffect(() => {
    if (active && previous.current === false) showToast(message);
    if (active !== null) previous.current = active;
  }, [active, message]);
}
