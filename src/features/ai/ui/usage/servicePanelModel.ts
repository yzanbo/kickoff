import { providerCan, providerShortName } from "@shared/ai/providers";
import type { ProviderStatus } from "@shared/ai/types";
import { usageErrorOf, type ProviderUsage } from "@shared/ai/usage";
import { PROVIDER_LABELS } from "@shared/settings/types";

/** 設定の「使用状況」の 1 つの AI に出すもの。connect = 「接続を開く」を出すか（入っていない・ログインしていないときだけ） */
export interface ServicePanelView extends Pick<ProviderUsage, "status" | "plan" | "account" | "windows" | "notes" | "message"> {
  connect: boolean;
}

/** API キーで使っているときの理由（AI が返した文がなければこれ） */
export const API_KEY_NO_PLAN_TEXT = "API キーで使っているため、プランの使用枠はありません";

/** 枠もプランもアカウントも出さない（取れないとき） */
const nothing = (): Pick<ServicePanelView, "plan" | "account" | "windows" | "notes"> => ({ plan: null, account: null, windows: [], notes: [] });

/**
 * 設定の「使用状況」に出す様子。
 * - 対応予定の AI（status.implemented が false）: Kickoff のチャットで使えないので、接続を案内しない（取れた枠は出し、取れなければ対応予定の文だけにする）
 * - 使える AI で枠が取れない: ログインの仕方と CLI の状態（status。まだ届いていなければ undefined）から理由を 1 行にし、
 *   入っていない・ログインしていないときだけ「接続を開く」を出す。API キーで使っているときは、もともとプランの枠がないので出さない
 * - それ以外: プランの使用枠の AI（Claude・Codex・Gemini）はステータスバーと同じ値を出し、取れなければ理由（その AI が返した見られない理由。なければ決まりの文）を、
 *   最新の取得に失敗したら直前の値に理由を添える
 */
export function servicePanelView(u: ProviderUsage, status: ProviderStatus | undefined): ServicePanelView {
  if (status?.implemented === false) return u.status === "ok" ? { ...u, connect: false } : { status: "unavailable", ...nothing(), connect: false };
  const reason = u.status === "ok" ? null : connectReason(u, status);
  if (reason) return { status: "unavailable", ...nothing(), ...reason };
  if (!providerCan(u.provider, "plan_usage")) return { ...u, connect: false };
  const error = usageErrorOf(u);
  if (u.status !== "ok") {
    const message = error ?? u.message ?? `${providerShortName(u.provider)} のプランの使用枠を取得できませんでした（API キーで使っている場合は枠がありません）`;
    return { status: error ? "error" : "unavailable", ...nothing(), plan: error ? u.plan : null, message, connect: false };
  }
  return { status: "ok", plan: u.plan, account: u.account, windows: u.windows, notes: u.notes, ...(error ? { message: `最新の取得に失敗: ${error}` } : {}), connect: false };
}

/** 枠が取れないとき、CLI の状態から分かる理由（分からなければ null で、AI が返した理由に任せる） */
function connectReason(u: ProviderUsage, status: ProviderStatus | undefined): { message: string; connect: boolean } | null {
  if (!status) return null;
  const label = PROVIDER_LABELS[u.provider];
  // AI が返した文（Google AI Studio で見る、など）のほうが詳しいので、あればそちら
  if (status.auth_mode === "api_key") return { message: (u.status === "unavailable" && u.message) || API_KEY_NO_PLAN_TEXT, connect: false };
  if (!status.installed) return { message: `${label} が見つかりません`, connect: true };
  if (!status.logged_in) return { message: `${label} にログインしていません`, connect: true };
  return null;
}
