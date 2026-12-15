// OpenAI の deprecations のページ（Markdown）からモデルの停止日を読み、知らせる文を作る純粋関数（scripts/check-agent-updates.mjs が使う）

/** OpenAI の公式 deprecations ページ（Markdown） */
export const OPENAI_DEPRECATIONS_URL = "https://developers.openai.com/api/docs/deprecations.md";

/** ページの表が読めないときの知らせ（フック・install-app 共通） */
export const UNREADABLE_DEPRECATIONS_NOTICE =
  "OpenAI の deprecations のページの表が読めなくなりました。`scripts/openai-deprecations.mjs` の読み方を直してください";

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const TARGET_HEADINGS = new Set(["upcoming deprecations", "past deprecations"]);
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** "**Feb 26, 2027**" や "Jan 6, 2027" を YYYY-MM-DD にする。Earliest estimate 等が付く形や実在しない日付は null */
export function parseMonthDayYear(cell) {
  const plain = String(cell ?? "")
    .trim()
    .replace(/^\*\*(.+)\*\*$/, "$1")
    .trim();
  const m = /^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/.exec(plain);
  if (!m) return null;
  const month = MONTHS[m[1]];
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (!month) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 後継の列からバッククォートと Markdown リンク記法を外す */
export function cleanReplacement(cell) {
  return String(cell ?? "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Affected model の欄からバッククォートのモデル名をすべて拾う。
 * 先頭のアンカー（<a id="..."></a>）を除いたあと、バッククォートで始まらない行（New fine-tuning training on … 等）は読まない
 */
export function extractAffectedModels(cell) {
  const body = String(cell ?? "")
    .trim()
    .replace(/^(?:<a\b[^>]*>\s*<\/a>\s*)+/i, "")
    .trimStart();
  if (!body.startsWith("`")) return [];
  const names = [];
  for (const match of body.matchAll(/`([^`]+)`/g)) {
    const name = match[1].trim();
    if (name) names.push(name);
  }
  return names;
}

/** Markdown の表の 1 行をセルの配列に割る（\| のエスケープは区切りにしない） */
function splitTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return null;
  const inner = trimmed.replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** Markdown の表の区切り行か（| --- | --- |） */
function isSeparatorRow(line) {
  return /^\|(?:\s*:?-+:?\s*\|)+\s*$/.test(line.trim());
}

/** 見出し（## Upcoming deprecations / ## Past deprecations）ごとの最初の表のヘッダーと行を取り出す */
function extractSectionTables(markdown) {
  const lines = String(markdown ?? "").split(/\r?\n/);
  const tables = new Map();
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const heading = /^##\s+(.+?)\s*$/.exec(lines[i]);
    if (heading) {
      const name = heading[1].toLowerCase();
      current = TARGET_HEADINGS.has(name) ? name : null;
      continue;
    }
    if (!current || tables.has(current)) continue;
    const header = splitTableRow(lines[i]);
    if (!header || i + 1 >= lines.length || !isSeparatorRow(lines[i + 1])) continue;
    const dataRows = [];
    let j = i + 2;
    while (j < lines.length) {
      const row = splitTableRow(lines[j]);
      if (!row) break;
      dataRows.push(row);
      j++;
    }
    tables.set(current, { header: header.map((h) => h.toLowerCase()), dataRows });
    i = j - 1;
  }
  return tables;
}

/** 表 1 つからモデルごとの候補（{ model, shutdown, replacement, notice, upcoming }）を取り出す。必要な列がなければ null */
function readTableCandidates(table, upcoming) {
  if (!table) return null;
  const shutdownIdx = table.header.indexOf("shutdown date");
  const modelIdx = table.header.findIndex((h) => h === "affected model" || h === "affected model or feature");
  const replacementIdx = table.header.findIndex((h) => h === "recommended replacement" || h === "listed replacement");
  const noticeIdx = table.header.indexOf("notice date");
  if (shutdownIdx < 0 || modelIdx < 0 || replacementIdx < 0) return null;

  const out = [];
  for (const cells of table.dataRows) {
    const models = extractAffectedModels(cells[modelIdx] ?? "");
    if (models.length === 0) continue;
    const shutdown = parseMonthDayYear(cells[shutdownIdx] ?? "");
    const replacement = cleanReplacement(cells[replacementIdx] ?? "");
    const noticeRaw = (noticeIdx >= 0 ? cells[noticeIdx] : "") ?? "";
    const notice = parseMonthDayYear(noticeRaw) ?? (noticeRaw.trim() || null);
    for (const model of models) {
      out.push({ model, shutdown, replacement, notice, upcoming });
    }
  }
  return out;
}

/** 同じモデルの複数候補から 1 つを選ぶ（日付が読める中で最も遅い日。同日なら Upcoming を優先。どれも読めなければ null 日の候補を 1 つ） */
function pickRow(candidates) {
  const dated = candidates.filter((c) => c.shutdown !== null);
  const pool = dated.length > 0 ? dated : candidates;
  const sorted = [...pool].sort((a, b) => {
    const as = a.shutdown ?? "";
    const bs = b.shutdown ?? "";
    if (as !== bs) return bs > as ? 1 : -1;
    return Number(b.upcoming) - Number(a.upcoming);
  });
  const chosen = sorted[0];
  return { model: chosen.model, shutdown: chosen.shutdown, replacement: chosen.replacement, notice: chosen.notice };
}

/**
 * deprecations.md を読み、Upcoming と Past の表からモデルごとの停止日一覧を作る。
 * いずれかの表の見出し・必要列・データ行・抽出モデルが 0 件なら unreadable: true にしつつ、読めた表の行は残す
 */
export function parseDeprecationsPage(markdown) {
  const tables = extractSectionTables(markdown);
  const upcomingTable = tables.get("upcoming deprecations");
  const upcomingCandidates = readTableCandidates(upcomingTable, true);
  const upcomingOk = Boolean(upcomingTable && upcomingTable.dataRows.length > 0 && upcomingCandidates && upcomingCandidates.length > 0);
  const pastTable = tables.get("past deprecations");
  const pastCandidates = readTableCandidates(pastTable, false);
  const pastOk = Boolean(pastTable && pastTable.dataRows.length > 0 && pastCandidates && pastCandidates.length > 0);

  const byModel = new Map();
  for (const c of [...(upcomingCandidates ?? []), ...(pastCandidates ?? [])]) {
    const list = byModel.get(c.model);
    if (list) list.push(c);
    else byModel.set(c.model, [c]);
  }
  const rows = [...byModel.values()].map(pickRow);
  return { unreadable: !upcomingOk || !pastOk, rows };
}

/** YYYY-MM-DD どうしの日数差（todayYmd から shutdownYmd まで。当日 0・過去は負） */
export function daysUntil(todayYmd, shutdownYmd) {
  const [ty, tm, td] = todayYmd.split("-").map(Number);
  const [sy, sm, sd] = shutdownYmd.split("-").map(Number);
  return Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / MS_PER_DAY);
}

/** フックで AI へ渡す文脈（止まる前と当日・過ぎたあとで先頭を変える） */
export function deprecationHookContext(row, todayYmd) {
  const days = daysUntil(todayYmd, row.shutdown);
  const replacement = row.replacement || "なし";
  const meta = `後継: ${replacement}。出典: ${OPENAI_DEPRECATIONS_URL}`;
  const action =
    "返答の最初に利用者へ短く知らせ、替えるかは利用者に任せてください（替えるときは `src/shared/voice/openaiModels.ts` の一覧と既定を直し、" +
    "`src/features/voice/ui/settings/voiceOptions.ts` の料金と説明、`src/features/voice/core/openai.ts` の送る形も新しいモデルの speech-to-text の案内で確かめる）。";
  if (days > 0) {
    return `OpenAI の文字起こしのモデル \`${row.model}\` は ${row.shutdown} に止まります（あと ${days} 日。${meta}）。${action}`;
  }
  return `\`${row.model}\` は ${row.shutdown} に止まりました。OpenAI の音声入力は失敗します（${meta}）。${action}`;
}

/** ターミナル（install-app の最後等）に出す 1 行 */
export function deprecationNoticeLine(row, todayYmd) {
  const days = daysUntil(todayYmd, row.shutdown);
  const replacement = row.replacement || "なし";
  const tail = "替えるときは、kickoff のチャットで「音声入力のモデルを替えて」と頼んでください";
  if (days > 0) {
    return `\`${row.model}\`（OpenAI の文字起こし）は ${row.shutdown} に止まります（あと ${days} 日。後継: ${replacement}）。${tail}`;
  }
  return `\`${row.model}\`（OpenAI の文字起こし）は ${row.shutdown} に止まりました。OpenAI の音声入力は失敗します（後継: ${replacement}）。${tail}`;
}

/** deprecations の覚えを聞き直すか（失敗後 1 時間未満は黙って待つ。そうでなければ 24 時間ごとに聞き直す。壊れた日付は再取得側へ倒す） */
export function needsDeprecationsFetch(cache, now, { checkEveryMs, retryAfterFailMs }) {
  const failedAt = Date.parse(cache?.failed_at);
  if (Number.isFinite(failedAt) && now - failedAt < retryAfterFailMs) return false;
  const checkedAt = Date.parse(cache?.checked_at);
  if (!Number.isFinite(checkedAt)) return true;
  return now - checkedAt >= checkEveryMs;
}

/** 覚えの行と見張るモデルを突き合わせ、今回知らせる項目の一覧を返す（フックなら同じ日に 1 回まで） */
export function selectDeprecationNotices(cache, models, { today, hook, dayOf }) {
  if (!Number.isFinite(Date.parse(cache?.checked_at))) return [];
  const byModel = new Map((cache.rows ?? []).map((r) => [r.model, r]));
  const items = [];
  const seen = new Set();
  let hasUnreadable = Boolean(cache.unreadable);
  for (const name of models) {
    if (seen.has(name)) continue;
    seen.add(name);
    const row = byModel.get(name);
    if (!row) continue;
    if (!row.shutdown) hasUnreadable = true;
    else items.push({ key: `${row.model}@${row.shutdown}`, kind: "model", row });
  }
  if (hasUnreadable) items.push({ key: "unreadable", kind: "unreadable" });
  if (!hook) return items;
  const notified = cache.notified ?? {};
  return items.filter((item) => !(notified[item.key] && dayOf(notified[item.key]) === today));
}
