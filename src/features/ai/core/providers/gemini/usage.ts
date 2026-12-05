// Gemini（agy）のプランの使用枠: 公式のコマンド agy usage --json の答えを Kickoff の形にする（会話を使わず、読んでも枠は減らない）
import type { UsageWindow } from "@shared/ai/types";
import type { ProviderUsage } from "@shared/ai/usage";
import { isoFromDate, usageResult, usageWindow } from "@/features/ai/core/providers/shared/usage";

/** agy usage --json の答え（agy 1.5.24 で確かめた形。使う所だけ） */
interface AgyUsageOutput {
  status?: string;
  response?: string;
  command?: { name?: string; data?: { groups?: AgyUsageGroup[] } };
}

/** 枠を分け合うモデルの組（"Gemini Models" など）と、その組の枠 */
interface AgyUsageGroup {
  name?: string;
  buckets?: AgyUsageBucket[];
}

/** 1 つの枠（window は枠の長さの名前 "weekly"・remaining_fraction は残りの割合 0〜1・reset_time は戻る時刻） */
interface AgyUsageBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string;
}

const result = usageResult("gemini");

/**
 * ログインしていないと答えた文か（agy 1.5.24 の本体の文字列: 会話を始める処理の "You are not logged into Antigravity." と、
 * 端末のない起動の "Print mode: not logged in and no controlling terminal…"。agy のログの「not logged in or uses business auth」は含めない）
 */
export const agyNotLoggedIn = (text: string): boolean => /You are not logged into Antigravity|Print mode: not logged in/.test(text);

/** 枠の長さの名前（確かめたのは weekly だけ。ほかはプランによって出る見込みの名前を読み、知らない名前は agy の枠の名前のまま） */
function windowLabel(bucket: AgyUsageBucket): string {
  const window = bucket.window ?? "";
  if (window === "weekly") return "週";
  if (window === "daily") return "日";
  const hours = /^(\d+)[_-]?h(?:our)?s?$/i.exec(window) ?? (window === "five_hour" ? ["", "5"] : null);
  if (hours) return `${hours[1]}時間`;
  return bucket.name ?? (window || "枠");
}

/** 組の短い名前（"Gemini Models" → "Gemini"。組が 2 つ以上のときに枠の名前に添える） */
const groupShort = (name: string | undefined) => name?.replace(/\s+Models?$/i, "").trim() || null;

/** 残りの割合（0〜1）を使った割合（%）に。なければ null（まだ分からない枠） */
const usedPercent = (remaining: number | undefined): number | null => (typeof remaining === "number" && Number.isFinite(remaining) ? (1 - remaining) * 100 : null);

/**
 * agy usage --json の標準出力を使用状況にする。枠は組（モデルの組）ごとの枠の並びのまま（週の枠だけのプランもある）。
 * 組が 2 つ以上なら枠の名前に組の名前を添える（「週（Gemini）」）。ログインしていないと答えたら null、形が違えば投げる
 */
export function agyUsageOf(stdout: string): ProviderUsage | null {
  let out: AgyUsageOutput;
  try {
    out = JSON.parse(stdout) as AgyUsageOutput;
  } catch {
    if (agyNotLoggedIn(stdout)) return null;
    throw new Error("agy usage --json の答えを読めませんでした");
  }
  if (out.status !== "SUCCESS") {
    if (agyNotLoggedIn(out.response ?? "")) return null;
    throw new Error(`agy usage が使用枠を返しませんでした（${out.response?.trim() || out.status || "答えなし"}）`);
  }
  const groups = out.command?.data?.groups ?? [];
  const windows: UsageWindow[] = groups.flatMap((group, g) =>
    (group.buckets ?? []).map((bucket, b) => {
      const label = windowLabel(bucket);
      const short = groups.length > 1 ? groupShort(group.name) : null;
      return usageWindow(bucket.id ?? `group${g}:${bucket.window ?? b}`, short ? `${label}（${short}）` : label, usedPercent(bucket.remaining_fraction), isoFromDate(bucket.reset_time));
    }),
  );
  return result.ok({ windows });
}
