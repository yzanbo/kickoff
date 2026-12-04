import type { StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import type { ContentBlock, StopReason } from "./protocol";

/** 断った理由だけを伝え直す回数の上限（1 回の実行で。伝えるたびに AI が続けて断られ続けるのを防ぐ） */
const MAX_DENIAL_FOLLOWUPS = 3;

export interface PromptLoopDeps {
  rpc: StdioRpc;
  sessionId: string;
  /** 作業中に伝えた発言をすぐ次の指示として送るか（AcpAgentSpec.steer） */
  steer: boolean;
  signal: AbortSignal;
  /** 止めたのにエージェントが指示の終わりを返さず、待つのをやめたとき */
  cancelledNow: Promise<"cancelled">;
  /** 指示が 1 つ終わるたび（区切られた指示も。書きかけの返答を記録に出す） */
  onPromptEnd(): void;
  /** 断った理由（AI に伝える文。呼ぶたびに取り出す） */
  takeDenials(): string[];
}

type PromptOutcome = { ok: true; stop: StopReason } | { ok: false; error: unknown };

const textBlock = (text: string): ContentBlock => ({ type: "text", text });

/**
 * 指示（session/prompt）を送って作業の終わりまで待つ。ACP の答えには理由の欄がないので、断った理由はいまの指示が終わってから次の指示で伝える。
 * 作業中に伝えた発言は、steer なら預からずにすぐ次の指示として送る（エージェントがいまの指示を end_turn で区切り、同じ会話で両方に答える）。
 * 区切られた指示の終わりは作業の終わりにせず、最後に送った指示の終わりまでを 1 つの作業にする。steer でなければ預かって、いまの指示が終わってから送る
 */
export function promptLoop(deps: PromptLoopDeps) {
  const tells: string[] = [];
  const sent: { done: Promise<PromptOutcome>; told: string | null }[] = [];
  let finished = false;
  const send = (prompt: ContentBlock[], told: string | null) => {
    const done = deps.rpc.request<{ stopReason: StopReason }>("session/prompt", { sessionId: deps.sessionId, prompt }).then(
      (res): PromptOutcome => {
        deps.onPromptEnd();
        return { ok: true, stop: res.stopReason };
      },
      (error: unknown): PromptOutcome => ({ ok: false, error }),
    );
    sent.push({ done, told });
  };

  async function wait(): Promise<StopReason> {
    let denialRounds = 0;
    for (;;) {
      const latest = sent.length - 1;
      const outcome = await Promise.race([sent[latest].done, deps.cancelledNow]);
      if (outcome === "cancelled") return "cancelled";
      // 待っている間に次の指示を送った（いまの指示は区切られただけで、作業は続く）
      if (sent.length - 1 !== latest) continue;
      if (!outcome.ok) {
        // 作業中に送った発言を受けなかった（エージェントが落ちたのではない）: 預かりに戻し、前の指示の終わりを待ってから送る
        const told = sent[latest].told;
        if (told !== null && latest > 0 && !deps.rpc.closed) {
          sent.pop();
          tells.push(told);
          continue;
        }
        throw outcome.error;
      }
      if (outcome.stop === "cancelled" || deps.signal.aborted) return outcome.stop;
      const told = tells.splice(0);
      const notes = deps.takeDenials();
      if (told.length === 0 && (notes.length === 0 || denialRounds >= MAX_DENIAL_FOLLOWUPS)) return outcome.stop;
      if (told.length === 0) denialRounds++;
      send([...notes, ...told].map(textBlock), null);
    }
  }

  return {
    /** 作業中に伝える（受け付けたら true。steer で、もう終わりを決めたあとなら false = コアが次の指示として送る） */
    tell(text: string): boolean {
      if (!deps.steer) {
        tells.push(text);
        return true;
      }
      if (finished) return false;
      send([textBlock(text)], text);
      return true;
    },
    /** 最初の指示を送り、作業の終わりの理由を返す */
    async run(first: ContentBlock[]): Promise<StopReason> {
      send(first, null);
      try {
        const stop = await wait();
        // 止めて待つのをやめたときも、届いた分の返答は記録に出す
        deps.onPromptEnd();
        return stop;
      } finally {
        finished = true;
      }
    },
    /** 送らずに残った発言を取り出す（止めた・失敗したときの知らせ） */
    takeUnsent: (): string[] => tells.splice(0),
  };
}
