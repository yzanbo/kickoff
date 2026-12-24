import { useState } from "react";
import { createGroup } from "@/features/groups/ui";

/**
 * プロジェクトのページで、チャットのグループを作る入力欄（一覧の上に出す。どのまとめ方のときも同じ）。onStart は書き始めたとき、
 * onCreated は作れたあとに呼ぶ（やめた・作れなかったときは呼ばないので、見え方を変えるのは onCreated で）
 */
export function useGroupCreate({ projectId, onStart, onCreated }: { projectId: number; onStart: () => void; onCreated: () => void }) {
  const [on, setOn] = useState(false);
  return {
    /** 入力欄を出しているか */
    on,
    start: () => {
      onStart();
      setOn(true);
    },
    submit: (name: string) => {
      setOn(false);
      void createGroup(projectId, name).then((created) => created && onCreated());
    },
    cancel: () => setOn(false),
  };
}
