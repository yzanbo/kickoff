// パレットの機能のコアの入口（ほかの機能はここだけを読む）。⌘K は画面だけの機能で、コアは AI が Kickoff の中を探して開くツールだけを持つ
import type { CoreFeature } from "@/foundation/core/feature";
import type { PaletteNames } from "@shared/palette/names";
import type { PaletteAiItems, PaletteChats } from "./aiTargets";
import { paletteToolGroup } from "./tools";

export type { PaletteAiItems, PaletteChatPlace, PaletteChats } from "./aiTargets";

/** パレットの API（palette は下の機能なので、チャットの所と画面の中の 1 件は上の機能が登録する。P はチャットのプロジェクトの形で、組み立てが決める） */
export interface PaletteApi<P> {
  /** chat が登録する: チャットの所の引き方と、画面への頼み方（登録するまで AI のツールを出さない） */
  provideChats(chats: PaletteChats<P>): void;
  /** 画面の中の 1 件の持ち主が、画面ごとに 1 つ登録する（ゴミ箱・Docker・タスク・Git・DB・GitHub） */
  addAiItems(items: PaletteAiItems<P>): void;
}

export interface PaletteEnv {
  /** AI が探すツールパネルの画面と設定の節と欄（組み立てが src/app/shared/paletteNames.ts で束ねて渡す） */
  names: PaletteNames;
}

/** Kickoff の中を探して開く AI のツール（P はチャットのプロジェクトの形。chat が所に入れて渡し、持ち主が読む） */
export function createPalette<P>(env: PaletteEnv): CoreFeature<PaletteApi<P>> {
  let chats: PaletteChats<P> | null = null;
  const items: PaletteAiItems<P>[] = [];
  return {
    name: "palette",
    api: {
      provideChats: (given) => void (chats = given),
      addAiItems(given) {
        // 同じ画面に 2 つ登録すると、どちらが item を引くか決まらない
        if (items.some((i) => i.view === given.view)) throw new Error(`画面「${given.view}」の 1 件はもう登録してある`);
        items.push(given);
      },
    },
    aiTools: [paletteToolGroup({ names: env.names, chats: () => chats, items: () => items })],
  };
}
