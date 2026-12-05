// ツールの答えを待つ時間に上限のある AI（CLI が MCP のツールを切る）のための、上限より前の答え方（時計のほかは純粋）:
// 利用者を待つツール（承認のカード）や時間のかかる処理は、切られる前に「まだ終わっていません」と先に答え、あとで終わった結果を deliver に渡す
// （次の指示で伝えるのは chat。止めた・消したチャットに伝えないのも受け手）
import { errorMessage } from "@shared/foundation/errors";
import type { LateAnswer, ToolResult } from "./tool";

/** AI に送る Kickoff からの知らせの頭（指示に添えた文を、AI が利用者の発言と取り違えないように） */
export const KICKOFF_NOTICE_HEAD = "Kickoff からの知らせ（利用者の発言ではありません）:";

/** 先に返す答え（AI が同じ頼みで呼び直さず、待たずに進めるか返答を終えるように） */
export function waitingAnswer(tool: string): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: `${tool} はまだ終わっていません（利用者の答えか、時間のかかる処理を待っています）。終わったら、Kickoff が結果を次の指示で伝えます。同じ頼みでもう一度呼ばずに、待たずにできることを進めるか、いまの返答を終えてください。`,
      },
    ],
  };
}

/** あとで終わった結果を伝える文（利用者の発言ではないと分かる頭を付ける。画像は中身を渡せないので印だけ） */
export function lateAnswerText(tool: string, result: ToolResult): string {
  const body = result.content.map((c) => (c.type === "text" ? c.text : "（画像）")).join("\n").trim() || "（結果の文はありません）";
  return [KICKOFF_NOTICE_HEAD, `先ほど「まだ終わっていません」と答えた ${tool} が${result.isError ? "失敗しました" : "終わりました"}。結果:`, body].join("\n");
}

/**
 * ツールの実行を、上限より前に答える形にする。afterMs までに終われば結果をそのまま返し、終わらなければ「まだ終わっていません」を先に返して、
 * あとで終わった結果を deliver に渡す。どちらか 1 回だけ（直に返した結果を、あとでもう一度伝えない）
 */
export function answerInTime(tool: string, running: Promise<ToolResult>, late: LateAnswer): Promise<ToolResult> {
  return new Promise((resolve) => {
    let answered = false;
    const timer = late.clock.setTimeout(() => {
      if (answered) return;
      answered = true;
      resolve(waitingAnswer(tool));
    }, late.afterMs);
    const settle = (result: ToolResult) => {
      if (answered) {
        late.deliver(tool, result);
        return;
      }
      answered = true;
      late.clock.clearTimeout(timer);
      resolve(result);
    };
    running.then(settle, (e: unknown) => settle({ content: [{ type: "text", text: errorMessage(e) }], isError: true }));
  });
}
