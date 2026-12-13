// AI の探すツール（search_kickoff）と開くツールの計算（純粋）: 探す相手（画面・設定の節と欄・持ち主が返す 1 件）・照合と並べ方・答えの文・画面と設定の引き方。
// 照合は ⌘K と同じ nameMatcher、並びは合い方だけ（使い方の点数・最近開いたものは渡さない）
import { nameMatcher } from "@shared/foundation/search/nameMatch";
import type { PaletteNames, ToolViewName } from "@shared/palette/names";
import type { SettingsItemName, SettingsScope, SettingsSectionName } from "@shared/settings/settingsNames";
import type { PaletteAiHit } from "./aiTargets";

/** 開くツールとその引数（答えの行にそのまま書く） */
export type AiOpenCall = { tool: "open_tool_view"; view: string; item?: string } | { tool: "open_settings"; id: string };

/** 探す相手 1 つ（kind は行の頭の種類の呼び名「画面」「設定の欄」「ゴミ箱」など） */
export interface AiSearchCandidate {
  kind: string;
  label: string;
  words: readonly string[];
  extras: readonly string[];
  hint: string;
  open: AiOpenCall;
}

/** 答えに並べる数の上限（超えた分は数だけ書く） */
export const AI_SEARCH_LIMIT = 20;

type SettingsNames = Pick<PaletteNames, "sections" | "items">;

/** そのチャットで使える画面（共通のチャットは共通にも出す画面だけ） */
export const usableViews = (views: readonly ToolViewName[], common: boolean): ToolViewName[] => views.filter((v) => !common || v.common === true);

/** そのチャットで使える設定の節と欄（アプリの設定と、そのチャットのプロジェクトの設定。共通のチャットのプロジェクトの設定は共通にも出すものだけ。欄は入る節が使えるものだけ） */
export function usableSettings(names: SettingsNames, common: boolean): { sections: SettingsSectionName[]; items: SettingsItemName[] } {
  const ok = (n: { scope: SettingsScope; common?: boolean }) => n.scope === "app" || !common || n.common === true;
  const sections = names.sections.filter(ok);
  const items = names.items.filter((i) => ok(i) && sections.some((s) => s.scope === i.scope && s.id === i.section));
  return { sections, items };
}

/** 設定の id（節は「app:display」、欄は「app:display/settings.theme」。プロジェクトの設定は「project:…」） */
export const settingsIdOf = (scope: SettingsScope, section: string, item: string | null = null): string => (item === null ? `${scope}:${section}` : `${scope}:${section}/${item}`);

/** 設定の置き場の呼び名（答えの文と行の添える文） */
export const settingsPlaceLabel = (scope: SettingsScope, common: boolean): string => (scope === "app" ? "設定" : common ? "共通の設定" : "このプロジェクトの設定");

/** 探す相手のうち、画面と設定の節と欄（持ち主が返す 1 件は hitCandidates） */
export function nameCandidates(names: PaletteNames, common: boolean): AiSearchCandidate[] {
  const views = usableViews(names.views, common).map((v): AiSearchCandidate => ({ kind: "画面", label: v.label, words: v.words, extras: [], hint: "ツールパネル", open: { tool: "open_tool_view", view: v.id } }));
  const { sections, items } = usableSettings(names, common);
  const sectionRows = sections.map(
    (s): AiSearchCandidate => ({ kind: "設定の節", label: s.label, words: s.words, extras: [], hint: settingsPlaceLabel(s.scope, common), open: { tool: "open_settings", id: settingsIdOf(s.scope, s.id) } }),
  );
  const itemRows = items.map((i): AiSearchCandidate => {
    const section = sections.find((s) => s.scope === i.scope && s.id === i.section);
    const hint = `${settingsPlaceLabel(i.scope, common)}の「${section?.label ?? i.section}」`;
    return { kind: "設定の欄", label: i.label, words: i.words, extras: [], hint, open: { tool: "open_settings", id: settingsIdOf(i.scope, i.section, i.id) } };
  });
  return [...views, ...sectionRows, ...itemRows];
}

/** 持ち主が返した 1 件を、探す相手に（開くのはその画面の open_tool_view） */
export const hitCandidates = (kind: string, view: string, hits: readonly PaletteAiHit[]): AiSearchCandidate[] =>
  hits.map((h) => ({ kind, label: h.label, words: h.words ?? [], extras: h.extras ?? [], hint: h.hint, open: { tool: "open_tool_view", view, item: h.item } }));

/** 当たったものを合い方の順に（名前がぴったりのものが先頭。同じ点数なら渡した順） */
export function rankCandidates(query: string, candidates: readonly AiSearchCandidate[]): AiSearchCandidate[] {
  const matchOf = nameMatcher(query);
  return candidates
    .flatMap((c, index) => {
      const match = matchOf({ names: [c.label, ...c.words], extras: c.extras });
      return match ? [{ c, match, index }] : [];
    })
    .sort((a, b) => Number(b.match.kind === "exact") - Number(a.match.kind === "exact") || b.match.score - a.match.score || a.index - b.index)
    .map((r) => r.c);
}

const callText = (open: AiOpenCall): string =>
  open.tool === "open_settings" ? `open_settings id=${JSON.stringify(open.id)}` : `open_tool_view view=${JSON.stringify(open.view)}${open.item === undefined ? "" : ` item=${JSON.stringify(open.item)}`}`;

/** 答えの文（1 行に 1 件、開くツールとその引数をそのまま書く。上限を超えた数と、読めなかったものの断りも書く） */
export function aiSearchText(query: string, ranked: readonly AiSearchCandidate[], notes: readonly string[] = []): string {
  const tail = notes.map((n) => `（${n}）`);
  if (ranked.length === 0)
    return [`「${query}」に当たるものはありません（探したのはツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナ。チャット・タスク・ノート・ファイルなどは、それぞれのツールで探す）。`, ...tail].join("\n");
  const shown = ranked.slice(0, AI_SEARCH_LIMIT);
  const lines = shown.map((c) => `- ${c.kind}「${c.label}」${c.hint ? `（${c.hint}）` : ""} → ${callText(c.open)}`);
  const rest = ranked.length - shown.length;
  return [`「${query}」で探した結果（${ranked.length} 件。開くときは → の後ろのツールと引数をそのまま使う）:`, ...lines, ...(rest > 0 ? [`ほかに ${rest} 件（言葉を足すと絞れる）`] : []), ...tail].join("\n");
}

/** open_tool_view に渡した画面（id か名前。大文字と小文字は区別しない）。ない画面は throw（共通のチャットが共通にない画面を頼んだら、それと分かる断り） */
export function findView(all: readonly ToolViewName[], common: boolean, given: string): ToolViewName {
  const usable = usableViews(all, common);
  const key = given.trim().toLowerCase();
  const pick = (views: readonly ToolViewName[]) => views.find((v) => v.id === key) ?? views.find((v) => v.label.toLowerCase() === key);
  const hit = pick(usable);
  if (hit) return hit;
  const listed = usable.map((v) => `${v.label}（${v.id}）`).join("、");
  const elsewhere = pick(all);
  if (elsewhere) throw new Error(`共通には「${elsewhere.label}」の画面はありません（共通で開ける画面: ${listed}）`);
  throw new Error(`「${given}」という画面はありません（開ける画面: ${listed}）`);
}

/** open_settings に渡した id の節と欄（id でなく名前なら、ぴったりの名前が 1 つだけのときに限って使う。なければ throw） */
export function findSettings(names: SettingsNames, given: string): { section: SettingsSectionName; item: SettingsItemName | null } {
  const sectionOf = (scope: SettingsScope, id: string) => names.sections.find((s) => s.scope === scope && s.id === id);
  const m = /^(app|project):([^/]+)(?:\/(.+))?$/.exec(given.trim());
  if (m) {
    const scope = m[1] as SettingsScope;
    const section = sectionOf(scope, m[2]);
    const item = m[3] === undefined ? null : (names.items.find((i) => i.scope === scope && i.section === m[2] && i.id === m[3]) ?? undefined);
    if (section && item !== undefined) return { section, item };
  } else {
    const key = given.trim().toLowerCase();
    const sections = names.sections.filter((s) => s.label.toLowerCase() === key);
    const items = names.items.filter((i) => i.label.toLowerCase() === key);
    if (sections.length + items.length === 1) {
      const item = items[0] ?? null;
      const section = item ? sectionOf(item.scope, item.section) : sections[0];
      if (section) return { section, item };
    }
  }
  throw new Error(`設定「${given}」はありません（search_kickoff で探した id をそのまま渡す）`);
}
