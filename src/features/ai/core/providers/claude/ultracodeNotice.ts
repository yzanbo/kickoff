// ultracode をオンにして始めたのに効いていないとき、作業の始めに知らせる（Claude Code は使えないときも失敗にせず、黙って外すため）
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { ultracodeStateOf } from "./wire";

/** 効いていないときの文（モデルが対応しているか分からないときは、理由を決めつけない） */
const NOT_ACTIVE = {
  supported: "ultracode は使われていません（ワークフローが無効になっています）",
  unknown: "ultracode は使われていません（このモデルが対応していないか、ワークフローが無効です）",
} as const;

/** `/名前` で始まる指示か（設定を見るだけのものもあり、送る前に見分けられない。`/Users/…` のようなパスは名前の後ろに / が続くので当たらない） */
const isCommand = (prompt: string) => /^\/[^\s/]+(?:\s|$)/.test(prompt.trimStart());

/**
 * 知らせる係。start は作業の始め（init）に 1 回だけ裏で読む（作業を待たせない。init は作業の途中にも届くことがある）。
 * 読めない・形が違うときは黙る。作業が終わったあとに届いた答えは捨てる
 */
export function createUltracodeNotice(q: object, params: Pick<ProviderTurnParams, "ultracode" | "compact" | "prompt">, notify: (message: string) => void) {
  let done = params.ultracode === null || params.compact || isCommand(params.prompt);
  let stopped = false;
  return {
    start() {
      if (done || !params.ultracode) return;
      done = true;
      const message = NOT_ACTIVE[params.ultracode.support];
      void ultracodeStateOf(q)
        .then(({ active }) => {
          if (active === false && !stopped) notify(message);
        })
        .catch(() => {});
    },
    stop() {
      stopped = true;
    },
  };
}
