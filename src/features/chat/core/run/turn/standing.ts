// 指示に添える文脈の組み立て: いまの様子の文脈（StandingContext。家系・タスクの中身）は、前に AI に届けた文と比べて添えるかを決め（planStanding）、
// 作業が最後まで終わったら覚え直す（rememberStanding）。1 回の作業では standingForTurn が動かすたびに選び、最後に動かした回の選び方で覚え直す。
// 一度だけの知らせ（turnContext）はあるときだけ添える。純粋（店・時計を読まない）。
// どの AI も添えた文を会話の記録に残し、前に添えた分は消えないので、毎回丸ごと添えると同じ文が積み重なって自動の圧縮を早める
import type { ProviderTurnResult } from "@/features/ai/core/index";
import { appendSections } from "@/features/chat/core/prompt/compose";
import type { StandingContext } from "./contributor";

/** 1 つの contributor が出した文脈（集めた order の順に並べる） */
export interface ContextPart {
  /** 出した contributor の name（様子の文脈の欄の名前） */
  name: string;
  standing: StandingContext | null;
  /** 一度だけの知らせ（なければ null） */
  once: string | null;
}

/** 前に AI に届けた様子の文脈の覚え（チャットごとに ChatRun が持つ。保存しない: 起動し直したら覚えがなく、次の実行で添え直す） */
export interface StandingMemory {
  /** 届けたセッション */
  sessionId: string;
  /** 届けたときの圧縮・消去の位置（lastCutId。これが進んだら、届けた文は要約になったか消えた） */
  cutId: number;
  /** 欄ごとの届けた文（様子がない欄・無くなったと伝えた欄は持たない） */
  texts: ReadonlyMap<string, string>;
}

/** 1 回動かすときに選んだ添え方（動かす直前に決め、作業が最後まで終わったら覚え直すのに使う） */
export interface StandingPlan {
  /** 動かすセッション（新しいセッションなら null） */
  sessionId: string | null;
  cutId: number;
  /** 欄ごとの、この回に添える文（様子の文か、無くなったときの 1 行） */
  added: ReadonlyMap<string, string>;
  /** 欄ごとの、いまの様子の文（様子がない欄は持たない） */
  current: ReadonlyMap<string, string>;
}

/**
 * 様子の文脈のうち、この回に添えるもの。添え直すのは、覚えがない（起動し直した・初めて動かす）・新しいセッション・届けたときと違うセッション・
 * 届けたあとに圧縮か消去をした（cutId が違う）ときは全部、そのほかは文が前に届けたものと違う欄だけ。同じセッションで様子が無くなった欄には、
 * 無くなったときの 1 行を添える（圧縮のあとも、要約に前の様子が残るので添える）。手で圧縮する実行は圧縮の指示だけを送るので選ばない（null。覚えも変えない）
 */
export function planStanding(memory: StandingMemory | null, at: { sessionId: string | null; cutId: number; compact: boolean }, parts: readonly ContextPart[]): StandingPlan | null {
  if (at.compact) return null;
  const sameSession = memory !== null && at.sessionId !== null && memory.sessionId === at.sessionId;
  // 届けた文が、いまも AI の会話にそのまま残っている
  const kept = sameSession && memory.cutId === at.cutId;
  const added = new Map<string, string>();
  const current = new Map<string, string>();
  for (const { name, standing } of parts) {
    if (!standing) continue;
    const before = sameSession ? memory.texts.get(name) : undefined;
    if (standing.text !== null) {
      current.set(name, standing.text);
      if (!kept || standing.text !== before) added.set(name, standing.text);
    } else if (before !== undefined) added.set(name, standing.gone);
  }
  return { sessionId: at.sessionId, cutId: at.cutId, added, current };
}

/**
 * 作業の終わりの覚え直し。最後まで終わった作業だけ覚え直す（止めた・失敗した作業のあとは前の覚えのまま: その回に添えた文は次にもう一度添える）。
 * 実際に動いたセッションが選んだときの予定と違えば（新しいセッションにした・AI がセッションを作り直した）、そのセッションにあるのはこの回に添えた様子だけとみなす。
 * セッションが分からなければ覚えを捨てる（次に全部添え直す）
 */
export function rememberStanding(memory: StandingMemory | null, plan: StandingPlan | null, result: Pick<ProviderTurnResult, "status" | "sessionId">): StandingMemory | null {
  if (plan === null || result.status !== "completed") return memory;
  if (result.sessionId === null) return null;
  const texts = result.sessionId === plan.sessionId ? plan.current : new Map([...plan.current].filter(([name, text]) => plan.added.get(name) === text));
  return { sessionId: result.sessionId, cutId: plan.cutId, texts };
}

/** 指示に添える文脈（contributor の順に、選んだ様子の文と一度だけの知らせ、最後に包みが足す文。どれもなければ null） */
export function turnContextOf(parts: readonly ContextPart[], plan: StandingPlan | null, wrapped: string | null): string | null {
  return appendSections(null, ...parts.flatMap((p) => [plan?.added.get(p.name) ?? null, p.once]), wrapped);
}

/**
 * 1 回の作業の様子の文脈。包み（AI の切り替えなど）は使うセッションを直して動かし直すことがあるので、動かすたびにそのセッションで選び（contextFor）、
 * 作業が終わったら最後に動かした回の選び方で覚え直す（remember）
 */
export function standingForTurn(memory: StandingMemory | null, parts: readonly ContextPart[]) {
  let last: StandingPlan | null = null;
  return {
    /** 動かす直前に、この回の指示に添える文脈を選ぶ（wrapped は包みが足す文） */
    contextFor(at: { sessionId: string | null; cutId: number; compact: boolean }, wrapped: string | null): string | null {
      last = planStanding(memory, at, parts);
      return turnContextOf(parts, last, wrapped);
    },
    /** 作業の終わりに覚え直した覚え（rememberStanding） */
    remember(result: Pick<ProviderTurnResult, "status" | "sessionId">): StandingMemory | null {
      return rememberStanding(memory, last, result);
    },
  };
}
