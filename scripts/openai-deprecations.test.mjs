import assert from "node:assert/strict";
import { test } from "vitest";
import {
  cleanReplacement,
  daysUntil,
  deprecationHookContext,
  deprecationNoticeLine,
  extractAffectedModels,
  needsDeprecationsFetch,
  parseDeprecationsPage,
  parseMonthDayYear,
  selectDeprecationNotices,
} from "./openai-deprecations.mjs";

// 本物の deprecations.md から抜き出した検証用の行
const SAMPLE_PAGE = `# Deprecations

## Overview

See below.

## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Jan 6, 2027** | <a id="2026-10-01-text-to-speech-models"></a>\`tts-1\` | Deprecated | \`gpt-realtime-2.1-mini\` | Oct 1, 2026 |
| **Jan 6, 2027** | \`gpt-4o-mini-tts\`, \`gpt-4o-mini-tts-2025-03-20\`, \`gpt-4o-mini-tts-2025-12-15\` | Deprecated | \`gpt-realtime-2.1-mini\` | Oct 1, 2026 |
| **Jan 20, 2027** | \`gpt-4o-mini-transcribe-2025-03-20\` | Deprecated | \`gpt-4o-mini-transcribe-2025-12-15\` | Jul 20, 2026 |
| **Feb 1, 2027** | \`gpt-5.5-cyber-preview\` | Deprecated | The most capable cyber model available to you. | Nov 5, 2026 |
| **Feb 26, 2027** | <a id="2026-08-26-transcription-models"></a>\`whisper-1\` | Deprecated | \`gpt-live-transcribe\` or \`gpt-transcribe\` | Aug 26, 2026 |
| **Feb 26, 2027** | \`gpt-4o-transcribe\` | Deprecated | \`gpt-live-transcribe\` or \`gpt-transcribe\` | Aug 26, 2026 |
| **Feb 26, 2027** | \`gpt-4o-mini-transcribe\`, \`gpt-4o-mini-transcribe-2025-12-15\` | Deprecated | \`gpt-live-transcribe\` or \`gpt-transcribe\` | Aug 26, 2026 |
| **Feb 26, 2027** | \`gpt-4o-transcribe-diarize\` | Deprecated | \`gpt-live-transcribe\` or \`gpt-transcribe\` | Aug 26, 2026 |

## Feature and endpoint deprecations

| Shutdown date | Affected feature or endpoint | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | \`gpt-transcribe\` | Deprecated | \`none\` | Aug 26, 2026 |
| **Feb 26, 2027** | \`/v1/audio/translations\` | Deprecated | [\`/v1/realtime/translations\`](https://developers.openai.com/api/docs/guides/realtime-translation.md) | Aug 26, 2026 |

## Past deprecations

| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| **Dec 11, 2026** | <a id="2026-06-11-gpt-5"></a>\`gpt-5\`, \`gpt-5-2025-08-07\` | \`gpt-6.2-sol\` | Jun 11, 2026 |
| **Sep 28, 2026** | \`babbage-002\` | \`gpt-5.6-terra\` | Sep 26, 2025 |
| **May 12, 2026** | \`dall-e-2\` | [Image generation guide](https://developers.openai.com/api/docs/guides/image-generation.md) | Nov 14, 2025 |
| **Mar 26, 2026** | <a id="2025-09-26-gpt-4-0314"></a>\`gpt-4-0314\` | \`gpt-5\`, or \`gpt-4.1\` | Sep 26, 2025 |
| **Mar 26, 2026** | \`gpt-4-0125-preview\` (including \`gpt-4-turbo-preview\` and \`gpt-4-turbo-preview-completions\`, which point to this snapshot) | \`gpt-5\` | Sep 26, 2025 |
| **Jun 6, 2025** | \`gpt-4-32k\` Historical price $60.00 / 1M input tokens + $120 / 1M output tokens | \`gpt-4o\` | Jun 6, 2024 |
| **Oct 28, 2024** | <a id="2024-08-29-babbage"></a>New fine-tuning training on \`babbage-002\` | \`gpt-4o-mini\` | Aug 29, 2024 |
| **Jun 13, 2024** Earliest estimate | <a id="2023-06-13"></a>\`gpt-4-0314\` Historical price $30.00 / 1M input tokens | \`gpt-4o\` | Jun 13, 2023 |
`;

test("日付: 月の略号・太字・1 桁の日を YYYY-MM-DD にし、Earliest estimate 等は null", () => {
  assert.equal(parseMonthDayYear("**Feb 26, 2027**"), "2027-02-26");
  assert.equal(parseMonthDayYear("**Jan 6, 2027**"), "2027-01-06");
  assert.equal(parseMonthDayYear("Aug 26, 2026"), "2026-08-26");
  assert.equal(parseMonthDayYear("**Jun 13, 2024** Earliest estimate"), null);
  assert.equal(parseMonthDayYear("**Feb 30, 2027**"), null);
  assert.equal(parseMonthDayYear("TBD"), null);
});

test("後継と Affected model の整形: バッククォートとリンクを外し、バッククォートで始まる欄のモデルだけ拾う", () => {
  assert.equal(cleanReplacement("`gpt-live-transcribe` or `gpt-transcribe`"), "gpt-live-transcribe or gpt-transcribe");
  assert.equal(cleanReplacement("[`/v1/realtime/translations`](https://example.test/a.md)"), "/v1/realtime/translations");
  assert.equal(cleanReplacement("[Image generation guide](https://example.test/b.md)"), "Image generation guide");

  assert.deepEqual(extractAffectedModels("<a id=\"x\"></a>`whisper-1`"), ["whisper-1"]);
  assert.deepEqual(extractAffectedModels("`gpt-4o-mini-transcribe`, `gpt-4o-mini-transcribe-2025-12-15`"), [
    "gpt-4o-mini-transcribe",
    "gpt-4o-mini-transcribe-2025-12-15",
  ]);
  assert.deepEqual(extractAffectedModels("`gpt-4-32k` Historical price $60.00"), ["gpt-4-32k"]);
  assert.deepEqual(
    extractAffectedModels("`gpt-4-0125-preview` (including `gpt-4-turbo-preview` and `gpt-4-turbo-preview-completions`, which point to this snapshot)"),
    ["gpt-4-0125-preview", "gpt-4-turbo-preview", "gpt-4-turbo-preview-completions"],
  );
  assert.deepEqual(extractAffectedModels("<a id=\"y\"></a>New fine-tuning training on `babbage-002`"), []);
  assert.deepEqual(extractAffectedModels("Fine-tuning on `davinci` Training price $30.00"), []);
});

test("表の読み取り: Upcoming と Past だけを読み、Feature 表・後継列だけの名前・部分一致・機能行を除外し、重複は最も遅い日を選ぶ", () => {
  const parsed = parseDeprecationsPage(SAMPLE_PAGE);
  assert.equal(parsed.unreadable, false);
  const byModel = new Map(parsed.rows.map((r) => [r.model, r]));

  // Feature and endpoint の行・後継列だけの gpt-transcribe は拾わない
  assert.equal(byModel.get("gpt-transcribe"), undefined);
  // 部分一致で別の行を誤認しない（完全一致のみ）
  assert.equal(byModel.get("gpt-4o-transcribe")?.shutdown, "2027-02-26");
  assert.equal(byModel.get("gpt-4o-transcribe-diarize")?.shutdown, "2027-02-26");
  assert.equal(byModel.get("gpt-4o-mini-transcribe")?.shutdown, "2027-02-26");
  assert.equal(byModel.get("gpt-4o-mini-transcribe-2025-03-20")?.shutdown, "2027-01-20");
  assert.equal(byModel.get("whisper-1")?.replacement, "gpt-live-transcribe or gpt-transcribe");

  // 複数の名前の欄・Historical price・(including …)・Past の表
  assert.equal(byModel.get("gpt-4o-mini-tts-2025-03-20")?.shutdown, "2027-01-06");
  assert.equal(byModel.get("gpt-5")?.shutdown, "2026-12-11");
  assert.equal(byModel.get("dall-e-2")?.replacement, "Image generation guide");
  assert.equal(byModel.get("gpt-4-32k")?.shutdown, "2025-06-06");
  assert.equal(byModel.get("gpt-4-turbo-preview")?.shutdown, "2026-03-26");

  // New fine-tuning training on `babbage-002`（2024-10-28）ではなくモデル行（2026-09-28）
  assert.equal(byModel.get("babbage-002")?.shutdown, "2026-09-28");
  // 同じモデルが 2 行あり片方が Earliest estimate でも、読める遅いほう（2026-03-26）を選び読めない扱いにしない
  assert.equal(byModel.get("gpt-4-0314")?.shutdown, "2026-03-26");
});

test("読めない判定: Upcoming の表がない・0 行・一致した行すべて日付が読めない場合", () => {
  assert.deepEqual(parseDeprecationsPage("<html><body>Error</body></html>"), { unreadable: true, rows: [] });
  assert.deepEqual(
    parseDeprecationsPage("## Upcoming deprecations\n\n| Shutdown date | Affected model | Recommended replacement |\n| --- | --- | --- |\n"),
    { unreadable: true, rows: [] },
  );

  // 一致行が Earliest estimate しかなく日付が読めない場合だけ unreadable として知らせる
  const onlyEstimate = parseDeprecationsPage(`## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Jun 13, 2024** Earliest estimate | \`gpt-4-0314\` | Deprecated | \`gpt-4o\` | Jun 13, 2023 |

## Past deprecations

| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| **Dec 11, 2026** | \`gpt-5\` | \`gpt-6.2-sol\` | Jun 11, 2026 |
`);
  assert.equal(onlyEstimate.unreadable, false);
  const notices = selectDeprecationNotices(
    { checked_at: "2026-12-15T00:00:00Z", unreadable: onlyEstimate.unreadable, rows: onlyEstimate.rows, notified: {} },
    ["gpt-4-0314"],
    { today: "2026-12-15", hook: true, dayOf: (t) => t.slice(0, 10) },
  );
  assert.deepEqual(notices, [{ key: "unreadable", kind: "unreadable" }]);

  // 一致しない行だけが Earliest estimate なら無視して黙る
  const unrelated = selectDeprecationNotices(
    { checked_at: "2026-12-15T00:00:00Z", unreadable: onlyEstimate.unreadable, rows: onlyEstimate.rows, notified: {} },
    ["gpt-transcribe"],
    { today: "2026-12-15", hook: true, dayOf: (t) => t.slice(0, 10) },
  );
  assert.deepEqual(unrelated, []);

  // 片方が正常な停止日・片方が日付不明のときは両方返す
  const mixed = selectDeprecationNotices(
    {
      checked_at: "2026-12-15T00:00:00Z",
      unreadable: false,
      rows: [{ model: "a", shutdown: "2027-02-26", replacement: "b" }, ...onlyEstimate.rows],
      notified: {},
    },
    ["a", "gpt-4-0314"],
    { today: "2026-12-15", hook: true, dayOf: (t) => t.slice(0, 10) },
  );
  assert.deepEqual(mixed.map((x) => x.key), ["a@2027-02-26", "unreadable"]);
});

test("文言生成と日数: 止まる前・当日・過ぎたときで文が切り替わり、後継に全角括弧を含んでも崩れない", () => {
  const row = { model: "gpt-4o-transcribe", shutdown: "2027-02-26", replacement: "gpt-live-transcribe or gpt-transcribe" };
  assert.equal(daysUntil("2027-02-20", "2027-02-26"), 6);
  assert.equal(daysUntil("2027-02-26", "2027-02-26"), 0);
  assert.equal(daysUntil("2027-03-01", "2027-02-26"), -3);

  const beforeHook = deprecationHookContext(row, "2027-02-20");
  assert.match(beforeHook, /OpenAI の文字起こしのモデル `gpt-4o-transcribe` は 2027-02-26 に止まります（あと 6 日。後継: gpt-live-transcribe or gpt-transcribe。出典: https:\/\/developers\.openai\.com\/api\/docs\/deprecations\.md）。返答の最初に/);
  assert.match(beforeHook, /src\/shared\/voice\/openaiModels\.ts.*voiceOptions\.ts.*core\/openai\.ts/);

  const withParen = deprecationHookContext({ model: "m", shutdown: "2027-02-26", replacement: "r（注）" }, "2027-02-20");
  assert.match(withParen, /後継: r（注）。出典:.*）。返答の最初に/);

  const onDayHook = deprecationHookContext(row, "2027-02-26");
  assert.match(onDayHook, /^`gpt-4o-transcribe` は 2027-02-26 に止まりました。OpenAI の音声入力は失敗します（後継: gpt-live-transcribe or gpt-transcribe。出典:/);

  const beforeLine = deprecationNoticeLine(row, "2027-02-20");
  assert.match(beforeLine, /^`gpt-4o-transcribe`（OpenAI の文字起こし）は 2027-02-26 に止まります（あと 6 日/);

  const pastLine = deprecationNoticeLine(row, "2027-03-01");
  assert.match(pastLine, /^`gpt-4o-transcribe`（OpenAI の文字起こし）は 2027-02-26 に止まりました。OpenAI の音声入力は失敗します/);
});

test("境界: 書式変更による抽出 0 件・Past 欠落/列不備時の行維持と警告併発・B2 優先順位・エスケープ・壊れたキャッシュ時刻", () => {
  // Upcoming にデータ行があってもバッククォート抽出 0 件なら unreadable
  const noBacktickUpcoming = parseDeprecationsPage(`## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | [gpt-4o-transcribe](https://example.test) | Upcoming | gpt-transcribe | Aug 26, 2026 |

## Past deprecations

| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| **Dec 11, 2026** | \`gpt-5\` | \`gpt-6.2-sol\` | Jun 11, 2026 |
`);
  assert.equal(noBacktickUpcoming.unreadable, true);

  // Past 見出し欠落・Past 列不備でも Upcoming の正常行は残り、モデル通知と unreadable 警告を両方出す
  const missingPast = parseDeprecationsPage(`## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | \`gpt-4o-transcribe\` | Upcoming | \`gpt-transcribe\` | Aug 26, 2026 |
`);
  assert.equal(missingPast.unreadable, true);
  assert.equal(missingPast.rows.length, 1);

  const brokenPastCols = parseDeprecationsPage(`## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | \`gpt-4o-transcribe\` | Upcoming | \`gpt-transcribe\` | Aug 26, 2026 |

## Past deprecations

| Date | Feature | Replacement |
| --- | --- | --- |
| **Dec 11, 2026** | \`gpt-5\` | \`gpt-6\` |
`);
  assert.equal(brokenPastCols.unreadable, true);
  const bothNotices = selectDeprecationNotices(
    { checked_at: "2026-12-15T00:00:00Z", unreadable: brokenPastCols.unreadable, rows: brokenPastCols.rows, notified: {} },
    ["gpt-4o-transcribe"],
    { today: "2026-12-15", hook: true, dayOf: (t) => t.slice(0, 10) },
  );
  assert.deepEqual(bothNotices.map((n) => n.key), ["gpt-4o-transcribe@2027-02-26", "unreadable"]);

  // B2: 同モデル・同停止日は Upcoming を優先、異なる 2 つの読める日付からは遅い日を選ぶ。\\| エスケープでも列がずれない
  const multi = parseDeprecationsPage(`## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | \`same-day\` | Upcoming | \`up-rep\` | Aug 26, 2026 |
| **Mar 26, 2026** | \`two-dates\` | Upcoming | \`early\` | Jan 1, 2026 |

## Past deprecations

| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| **Feb 26, 2027** | \`same-day\` | \`past-rep\` | Aug 26, 2026 |
| **Feb 26, 2027** | \`two-dates\` Name \\| Note | \`later\` | Sep 1, 2026 |
`);
  assert.equal(multi.unreadable, false);
  const byModel = new Map(multi.rows.map((r) => [r.model, r]));
  assert.equal(byModel.get("same-day")?.replacement, "up-rep");
  assert.equal(byModel.get("two-dates")?.shutdown, "2027-02-26");
  assert.equal(byModel.get("two-dates")?.replacement, "later");

  // 不正な時刻文字列が入っても再取得可能として倒し、無限待機しない
  const opts = { checkEveryMs: 86_400_000, retryAfterFailMs: 3_600_000 };
  const now = Date.parse("2026-12-15T12:00:00Z");
  assert.equal(needsDeprecationsFetch({ checked_at: "not-a-date", failed_at: "also-bad" }, now, opts), true);
  assert.equal(needsDeprecationsFetch({ checked_at: "2026-12-15T11:00:00Z", failed_at: "not-a-date" }, now, opts), false);
});
