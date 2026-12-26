// ペアリングの QR・手で打った番号の読み方。QR は本体の画面が出す <つなぐ先>/pair?code=…&host=<本体の ID>（@shared/devices/pairing の pairingLink）
import { realTimers, type Timers } from "@shared/foundation/time";
import type { PairingClaimBody, PairingClaimResult, PairingPollResult } from "@shared/devices/types";
import { API_VERSION_HEADER } from "@shared/foundation/api/version";
import { APP_API_VERSION } from "./version";

/** QR から読んだもの（つなぐ先の URL・使い捨ての番号・本体の ID） */
export interface PairingTarget {
  url: string;
  code: string;
  host_id: string | null;
}

/** つなぐ先の URL を整える（https だけ。末尾の / は落とす）。使えなければ null */
export function normalizeHostUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    // 平文の http は Android のアプリが既定で断る（Tailscale Serve の https を使う）
    if (url.protocol !== "https:") return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** QR の文を読む（本体の画面の QR でなければ null） */
export function parsePairingLink(text: string): PairingTarget | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.pathname.endsWith("/pair")) return null;
  const code = url.searchParams.get("code")?.replace(/\D/g, "") ?? "";
  if (code.length !== 6) return null;
  const base = `${url.origin}${url.pathname.slice(0, -"/pair".length)}`;
  return { url: base, code, host_id: url.searchParams.get("host") };
}

/** 本体に「つなぎたい」と頼む（認証の外。番号の区切りの - は本体が読み飛ばす） */
export async function claimPairing(target: PairingTarget, name: string, fetchFn: typeof fetch = fetch): Promise<PairingClaimResult> {
  const res = await fetchFn(`${target.url}/pairing/claim`, {
    method: "POST",
    headers: { "content-type": "application/json", [API_VERSION_HEADER]: String(APP_API_VERSION) },
    body: JSON.stringify({ code: target.code, name } satisfies PairingClaimBody),
  });
  const body = (await res.json().catch(() => ({}))) as PairingClaimResult & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `つなげません（${res.status}）`);
  return body;
}

/** 本体の画面で答えたかを聞く（つないだら、端末のトークンが 1 回だけ届く） */
export async function pollPairing(url: string, claim: PairingClaimResult, fetchFn: typeof fetch = fetch): Promise<PairingPollResult> {
  const res = await fetchFn(`${url}/pairing/requests/${encodeURIComponent(claim.request_id)}`, {
    method: "POST",
    headers: { "content-type": "application/json", [API_VERSION_HEADER]: String(APP_API_VERSION) },
    body: JSON.stringify({ secret: claim.secret }),
  });
  if (!res.ok) throw new Error(`結果を聞けません（${res.status}）`);
  return (await res.json()) as PairingPollResult;
}

/** 頼みを取り下げる（Mac の確かめを消し、すぐ頼み直せるように）。届かなくても投げない（Mac の画面で断るか、期限が切れれば消える） */
export async function withdrawPairing(url: string, claim: PairingClaimResult, fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn(`${url}/pairing/requests/${encodeURIComponent(claim.request_id)}/withdraw`, {
    method: "POST",
    headers: { "content-type": "application/json", [API_VERSION_HEADER]: String(APP_API_VERSION) },
    body: JSON.stringify({ secret: claim.secret }),
  }).catch(() => {});
}

/** 答えを聞く間隔 */
export const PAIRING_POLL_MS = 2_000;
/** 答えが返ってこなくても、これだけたったら次を聞く（Expo の fetch には時間切れがない） */
export const PAIRING_ANSWER_MS = 10_000;

/**
 * 答えが出るまで、少しずつ聞き続ける（返す関数でやめる。答えの出る前なら withdraw で頼みも取り下げる）。通信の失敗では待つのをやめず、tell で知らせて聞き直す（次に聞けたら null）。
 * 遅れて届いた答えも受ける（トークンは 1 回しか渡らないので、捨てると番号の出し直しになる）。
 * 本体は期限が切れたら expired を返すので、本体に届く限り、いつまでも待ち続けることはない
 */
export function waitForPairing(poll: () => Promise<PairingPollResult>, tell: (error: string | null) => void, settle: (result: Exclude<PairingPollResult, { status: "pending" }>) => void, withdraw: () => void, timers: Pick<Timers, "timer"> = realTimers): () => void {
  let alive = true;
  let cancel = () => {};
  const stop = () => {
    alive = false;
    cancel();
  };
  const ask = () => {
    let waiting = true;
    const next = (ms: number) => {
      cancel();
      cancel = timers.timer(ask, ms);
    };
    const answered = (error: string | null) => {
      if (!alive) return;
      tell(error);
      if (waiting) next(PAIRING_POLL_MS);
      waiting = false;
    };
    cancel = timers.timer(() => {
      waiting = false;
      ask();
    }, PAIRING_ANSWER_MS);
    poll().then(
      (result) => {
        if (result.status === "pending") return answered(null);
        if (!alive) return;
        stop();
        tell(null);
        settle(result);
      },
      (e: unknown) => answered(e instanceof Error ? e.message : String(e)),
    );
  };
  ask();
  return () => {
    if (!alive) return;
    stop();
    withdraw();
  };
}
