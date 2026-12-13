// 二重の落とし方: スピーカーから鳴った相手の声がマイクにも入ると、同じ言葉がマイクの側とアプリの側の両方に起こされる。
// マイクの側の発言ごとに、前後 WINDOW_MS のアプリの側の文と 2 文字の組の重なりを見て、確かな二重（DROP 以上）だけを消す。
// 迷う所（AMBIGUOUS〜DROP）は残す（こちらの発言を消さない）。イヤホンかは見分けず、いつも当てる（二重がなければ何も消えない）
import type { Utterance } from "./transcriptModel";

/** アプリの側の文を集める、マイクの側の発言の前後の幅 */
const WINDOW_MS = 3000;
/** これ以上重なれば、相手の声の写りとして消す */
export const ECHO_DROP = 0.6;
/** これ以上 ECHO_DROP 未満は迷う（残す） */
export const ECHO_AMBIGUOUS = 0.3;

/** 比べる前にそろえる（全角・半角と大文字・小文字をそろえ、空白・句読点・記号を落とす） */
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** 2 文字の組（並びの重なりは数えず、組の有無だけを見る） */
export function bigrams(text: string): Set<string> {
  const chars = [...normalize(text)];
  const out = new Set<string>();
  for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
  return out;
}

/** マイクの側の文の 2 文字の組のうち、アプリの側の文にもあるものの割合（マイクの側が 1 文字以下なら 0 = 見分けられないので残す） */
export function echoOverlap(mic: string, app: string): number {
  const a = bigrams(mic);
  if (a.size === 0) return 0;
  const b = bigrams(app);
  let shared = 0;
  for (const g of a) if (b.has(g)) shared++;
  return shared / a.size;
}

export interface EchoJudged {
  kept: Utterance[];
  /** 消した発言（その時間はマイクの側の話者分離からも外す: スピーカーの声を話者に数えないため） */
  dropped: Utterance[];
  /** 迷って残した発言 */
  ambiguous: Utterance[];
}

/** マイクの側の発言から、アプリの側の写りを落とす（app は前の区切りの分も含めてよい。アプリの側の発言はそのまま） */
export function dropEchoes(mic: readonly Utterance[], app: readonly Utterance[]): EchoJudged {
  const out: EchoJudged = { kept: [], dropped: [], ambiguous: [] };
  for (const u of mic) {
    const near = app.filter((a) => a.endMs >= u.startMs - WINDOW_MS && a.startMs <= u.endMs + WINDOW_MS).map((a) => a.text);
    const score = near.length === 0 ? 0 : echoOverlap(u.text, near.join(""));
    if (score >= ECHO_DROP) out.dropped.push(u);
    else {
      out.kept.push(u);
      if (score >= ECHO_AMBIGUOUS) out.ambiguous.push(u);
    }
  }
  return out;
}
