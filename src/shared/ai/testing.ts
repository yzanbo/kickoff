// AI のテストのデータ（テストからだけ使う）
import type { ProviderStatus } from "@shared/ai/types";
import type { PayAsYouGo, ProviderUsage } from "@shared/ai/usage";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";

/** AI の CLI の状態（名前は PROVIDER_LABELS、対応済み・入っている・ログインしている。できること capabilities は空 = 要るテストが渡す） */
export function makeProviderStatus(id: ProviderId, patch: Partial<ProviderStatus> = {}): ProviderStatus {
  return { id, label: PROVIDER_LABELS[id], implemented: true, installed: true, logged_in: true, detail: "", capabilities: [], ...patch };
}

/** AI の使用状況（取れた・プランも枠も補足もない。要るものはテストが渡す） */
export function makeProviderUsage(provider: ProviderId, patch: Partial<ProviderUsage> = {}): ProviderUsage {
  return { provider, status: "ok", plan: null, account: null, windows: [], notes: [], pay_as_you_go: null, fetched_at: "2026-11-18T00:00:00Z", ...patch };
}

/** 上限のあとの支払いの様子（オン・有限・残りも使った分も分からない。通貨は USD） */
export function makePayAsYouGo(patch: Partial<PayAsYouGo> = {}): PayAsYouGo {
  return { enabled: true, unlimited: false, balance: null, utilization: null, used: null, limit: null, currency: "USD", spending: null, checked_at: null, ...patch };
}
