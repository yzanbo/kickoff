// AI の設定で、書きかけのあるファイルを離れる前の確かめ
import { useRef } from "react";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";

interface Current {
  projectId: number;
  /** 作業場所を替えた回数 */
  moves: number;
  selectedPath: string | null;
  dirty: boolean;
  surface: string;
}

/** current は、描き直しを待たない、いまの様子 */
export function useAiConfigLeave(current: () => Current) {
  const asking = useRef(false);
  return {
    /** 聞いている途中か（ひとりでに開くものは、確かめを重ねずにやめる） */
    leaving: () => asking.current,
    /** filePath を開くために離れてよいか聞く（同じファイルを開き直すなら聞かない。null = 前の中身だけを見る）。聞いている間に作業場所が替わったら、頼みごとやめる */
    mayLeave: async (filePath: string | null): Promise<boolean> => {
      const cur = current();
      if (!cur.dirty || cur.selectedPath === filePath) return true;
      asking.current = true;
      const ok = await confirmLeave((e) => e.surface === cur.surface && e.key === `aiconfig:${cur.projectId}:${cur.selectedPath}`, {
        action: filePath === null ? "前の中身を開く前に、" : "別の設定ファイルを開く前に、",
      });
      asking.current = false;
      return ok && cur.moves === current().moves;
    },
  };
}
