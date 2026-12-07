// ACP の AI のプランの使用枠: ACP に枠を読むメソッドはない（usage_update は文脈の量）ので、CLI の会話を使わない公式のコマンドで読む（Gemini は agy usage --json）
import os from "node:os";
import { errorMessage } from "@shared/foundation/errors";
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { CommandError, runCommand } from "@/foundation/core/system/exec";
import type { ProviderAuth } from "@/features/ai/core/providers/keys";
import { usageResult } from "@/features/ai/core/providers/shared/usage";
import type { AcpLoginKnown } from "./loginState";

/** 使用枠を読むコマンドの決まり（CLI ごと） */
export interface AcpUsageSpec {
  /** 引数（agy は usage --json） */
  args: string[];
  /** 答えを待つ長さ（ms） */
  timeoutMs: number;
  /** 標準出力を使用状況にする（ログインしていないと答えたら null。形が違えば投げる） */
  read(stdout: string): ProviderUsage | null;
  /** 失敗の文（標準エラー）がログインしていないことを表すか */
  notLoggedIn(text: string): boolean;
  /** API キーで動かすときの文（プランの使用枠はないので、確かめ先を出す） */
  apiKeyMessage: string;
}

export interface AcpUsageDeps {
  id: ProviderId;
  label: string;
  /** CLI（見つからなければ null） */
  executable: string | null;
  installHint: string;
  /** ログインしていないときの案内 */
  notLoggedIn: string;
  spec: AcpUsageSpec;
  /** 起動の環境（API キーの変数を外したもの。CLI 自身のログインで読む） */
  env: Record<string, string | undefined>;
  /** 設定のログインの仕方（省けばサブスク） */
  auth?(): Promise<ProviderAuth>;
  /** ログインの様子（覚えがあればそれ、なければ CLI に聞く。ログインに関わらない CLI は null） */
  login(): Promise<AcpLoginKnown | null>;
  /** 読んで分かったログインの様子を覚えに渡す */
  noteLogin(loggedIn: boolean): void;
  /** コマンドの実行（テストは偽物。省けば runCommand） */
  run?: typeof runCommand;
}

/** コマンドの失敗の短い文（CLI のログを丸ごと出さない） */
function failureOf(label: string, e: unknown): Error {
  const cause = e instanceof CommandError ? (e.cause as { killed?: boolean } | undefined) : undefined;
  if (cause?.killed) return new Error(`${label} が時間内に使用枠を答えませんでした`);
  if (e instanceof CommandError && typeof e.code === "number") return new Error(`${label} の使用枠のコマンドが失敗しました（終了コード ${e.code}）`);
  return new Error(errorMessage(e).split("\n")[0] ?? "");
}

/**
 * プランの使用枠を読む。入っていない・API キーで動かす・ログインしていない（覚えか CLI に聞いた答え）ときは、コマンドを起動せずに見られない理由を返す。
 * コマンドは一時フォルダで、API キーを外した環境で流す（作業場所の決まりのファイルを読ませない・CLI 自身のログインの枠を読む）。
 * Kickoff の砂場では包まない（ログインの鍵をキーチェーンから読み、CLI の置き場に書くため。ログインの確かめと同じ）
 */
export async function readAcpUsage(d: AcpUsageDeps): Promise<ProviderUsage> {
  const result = usageResult(d.id);
  if (!d.executable) return result.unavailable(d.installHint);
  if ((await d.auth?.())?.mode === "api_key") return result.unavailable(d.spec.apiKeyMessage);
  const known = await d.login();
  if (known && "error" in known) throw new Error(`ログインの様子を確かめられませんでした: ${known.error}`);
  if (known && !known.loggedIn) return result.unavailable(d.notLoggedIn);
  let stdout: string;
  try {
    stdout = await (d.run ?? runCommand)(d.executable, d.spec.args, { cwd: os.tmpdir(), env: d.env, timeout: d.spec.timeoutMs });
  } catch (e) {
    if (!(e instanceof CommandError && d.spec.notLoggedIn(e.stderr))) throw failureOf(d.label, e);
    d.noteLogin(false);
    return result.unavailable(d.notLoggedIn);
  }
  const usage = d.spec.read(stdout);
  d.noteLogin(usage !== null);
  if (!usage) return result.unavailable(d.notLoggedIn);
  const plan = usage.status === "ok" ? (usage.plan ?? known?.plan ?? null) : usage.plan;
  return plan === usage.plan ? usage : { ...usage, plan };
}
