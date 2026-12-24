import type { ModelOption } from "./types";
import { providerCan } from "./providers";
import { EFFORT_LEVELS, PERMISSION_MODES, type EffortLevel, type PermissionMode, type ProviderId } from "@shared/settings/types";

/** 各 AI の系統（性能の高い順。Gemini の一覧に混ざる Claude は後ろに置く） */
const CLAUDE_FAMILIES = ["fable", "opus", "sonnet", "haiku"] as const;
const CODEX_FAMILIES = ["astra", "sol", "terra", "luna"] as const;
const GEMINI_FAMILIES = ["carbon", "neon", "hydrogen", "argon", "ultra", "pro", "flash"] as const;
const FAMILY_ORDER = [...CLAUDE_FAMILIES, ...CODEX_FAMILIES, ...GEMINI_FAMILIES, "orchestrator", ...CLAUDE_FAMILIES.map((f) => `claude ${f}`)];
const FAMILY_RANK = new Map(FAMILY_ORDER.map((name, i) => [name, i]));

const titleCase = (s: string) => s.replace(/\S+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
const familyRank = (name: string) => FAMILY_RANK.get(name.toLowerCase()) ?? FAMILY_ORDER.length;
const formatVersion = (raw: string) => (raw.includes(".") ? raw : `${raw}.0`);
const joinModelLabel = (family: string, version: string) => (version ? `${family} ${version}` : family);
const stripParens = (v: string) => v.replace(/^\((.*)\)$/, "$1");

const prefixedPattern = (prefix: string, families: readonly string[]) =>
  new RegExp(`^${prefix}[-\\s]+(\\d+(?:\\.\\d+)*)[-\\s]+(${families.join("|")})$`, "i");

const PREFIXED_PATTERNS = [prefixedPattern("GPT", CODEX_FAMILIES), prefixedPattern("Gemini", GEMINI_FAMILIES)];
const ORCHESTRATOR_PATTERN = /^Orchestrator\s+\(\s*(\S[^()]*?)\s*\)$/i;
const TRAILING_VERSION_PATTERN = /^(.*?)\s+(\d+(?:\.\d+)*)$/;

/** 同じ系統内の並び順（Orchestrator 内の系統ランクを優先し、世代は新しい順、未知同士は元の順を保つ） */
function compareVersions(a: string, b: string): number {
  const rankDiff = familyRank(stripParens(a)) - familyRank(stripParens(b));
  if (rankDiff !== 0) return rankDiff;
  if (/^\d/.test(a) && /^\d/.test(b)) return b.localeCompare(a, "en", { numeric: true });
  return 0;
}

export interface ModelGroup {
  family: string;
  items: { value: string; version: string; label: string; description: string }[];
}

/** "Opus 5.5"・"GPT-6.1-Sol"・"Gemini 4 Neon"・"Orchestrator (Neon)" を系統と世代に分ける。整数の世代は "5.0" のように表記する */
export function splitModelLabel(label: string): { family: string; version: string } {
  for (const pattern of PREFIXED_PATTERNS) {
    const m = label.match(pattern);
    if (m) return { family: titleCase(m[2]), version: formatVersion(m[1]) };
  }

  const orchestrator = label.match(ORCHESTRATOR_PATTERN);
  if (orchestrator) {
    const inner = orchestrator[1].trim();
    // 既知の系統は表記を揃えてランク比較できるようにし、未知の系統は元の表記を残す
    const normalized = FAMILY_RANK.has(inner.toLowerCase()) ? titleCase(inner) : inner;
    return { family: "Orchestrator", version: `(${normalized})` };
  }

  const m = label.match(TRAILING_VERSION_PATTERN);
  if (!m?.[1] || !m[2]) return { family: label, version: "" };
  return { family: m[1], version: formatVersion(m[2]) };
}

/** モデルをファミリーごとにまとめ、新しいバージョン・性能順から並べる */
export function groupModels(models: ModelOption[]): ModelGroup[] {
  const groups = new Map<string, ModelGroup>();
  for (const m of models) {
    const { family, version } = splitModelLabel(m.label);
    const group = groups.get(family) ?? { family, items: [] };
    // 同じバージョンが別名（opus と claude-opus-5-5 など）で重複したら最初のものを使う
    if (!group.items.some((i) => i.version === version)) {
      group.items.push({ value: m.value, version, label: joinModelLabel(family, version), description: m.description });
    }
    groups.set(family, group);
  }
  const sorted = [...groups.values()];
  for (const g of sorted) g.items.sort((a, b) => compareVersions(a.version, b.version));
  return sorted.sort((a, b) => familyRank(a.family) - familyRank(b.family));
}

/** 閉じた状態で見せる名前（"Opus 5.5"） */
export function modelDisplayName(models: ModelOption[], value: string | null): string {
  const m = models.find((x) => x.value === value);
  if (!m) return value ?? (models.length > 0 ? "既定" : "読み込み中…");
  const { family, version } = splitModelLabel(m.label);
  return joinModelLabel(family, version);
}

/** 設定欄などの `<option>` 文字列（説明がない Gemini 等では "4.0 — " や "4.0" だけにせず完全な名前を出す） */
export function modelOptionLabel(item: Pick<ModelGroup["items"][number], "version" | "label" | "description">): string {
  if (!item.description) return item.label;
  return `${item.version || item.label} — ${item.description}`;
}

/** モデルの一覧から、その値（選んだ値・別名・AI が知らせた ID。日付付きの ID も）のモデルを探す */
export function findModel(models: readonly ModelOption[], value: string): ModelOption | undefined {
  return models.find((m) => m.value === value) ?? models.find((m) => m.resolved_model !== undefined && (value === m.resolved_model || value.startsWith(`${m.resolved_model}-`)));
}

/**
 * そのモデルで選べる推論の深さ。モデルが分からなければ（既定のモデル・一覧にない）、その AI のどれかのモデルが持つもの
 * （ほかの AI だけの深さ（Codex の Ultra など）を出さないように）。一覧もまだなければすべて
 */
export function effortsFor(model: ModelOption | undefined, models: readonly ModelOption[]): readonly EffortLevel[] {
  if (model) return model.efforts;
  const known = EFFORT_LEVELS.filter((level) => models.some((m) => m.efforts.includes(level)));
  return known.length > 0 ? known : EFFORT_LEVELS;
}

/** ファストモードの対応状況（supported = 対応、unsupported = 非対応、loading = 取得中、unknown = 未通知） */
export type FastSupport = "supported" | "unsupported" | "loading" | "unknown";

/** 対応の通知がない場合を、非対応や対応済みと混同しない（AI 自体が非対応なら常に unsupported）。 */
export function fastSupportOf(model: ModelOption | undefined, loading: boolean, provider?: ProviderId): FastSupport {
  if (provider !== undefined && !providerCan(provider, "fast_mode")) return "unsupported";
  if (model?.supports_fast_mode === true) return "supported";
  if (model?.supports_fast_mode === false) return "unsupported";
  return loading ? "loading" : "unknown";
}

/**
 * 見せて送るファストモード（チャット欄とタスクの「頼むチャットの AI」の欄で同じ）。対応が確かなときだけ選んだ値で、取得中・分からない間はオフ
 * （希望は消さずに持っておき、実行には渡さない。省くと既存のチャットの前の値のまま送られ、見せた値と食い違う）
 */
export const effectiveFastMode = (fastSupport: FastSupport, picked: boolean): boolean => fastSupport === "supported" && picked;

/** そのモデルで選べる権限モード（Auto mode は対応しているモデルだけ。モデルが分からなければすべて） */
export function permissionChoices(model: ModelOption | undefined): PermissionMode[] {
  return PERMISSION_MODES.filter((p) => p !== "auto" || !model || model.supports_auto_mode);
}
