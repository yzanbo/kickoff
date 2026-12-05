# 使用状況の見張り（`features/ai/core/usage`）

AI ごとの使用状況（`ProviderUsage`）を 1 つの形で持って配る `UsageMonitor`。取り方は各 AI の `usage.ts`（束ねるのは `providers/usageFetchers.ts`）、支払いの様子は `spending.ts`。

## 決まり
- 同じ AI の取得に相乗りし、終わった AI から SSE（`usage`）で配る。一覧の最初の取得も待ち時間に上限を設け、1 つが失敗してもほかは出す。
- プランの枠の AI（`plan_usage`: Claude・Codex・Gemini）は、1 分ごとと、その AI の作業の終わり・ログインし終えたときに読む（枠は Kickoff の外と共有。読んでも減らない）。読めなくても直前の値を残して理由を添える。
- 見られない（`unavailable`: 入っていない・ログインしていない・API キー）AI は自動では読まない（CLI を起動しない）。読めなかったら 2 分から倍に 30 分まで空ける（`retryDelayMs`）。「更新」（force）はその場で読む。
- 枠は AI が返した並びと数のまま（Gemini は週の枠だけのプランがある）。上限のあとの支払いは `paysOverage`（Claude の超過分）と `paysByCredits`（Codex のクレジット）で分ける。
- AI のツール get_usage（`../tools.ts`）は、チャットの AI の枠か、`scope: all` で枠を読める AI のすべてを返す。

## 落とし穴
- テスト: `monitor.test.ts`（偽の時計 `manualClock`。終わった取得の片付けまで流してから進める）・`../routes.usage.test.ts`。
