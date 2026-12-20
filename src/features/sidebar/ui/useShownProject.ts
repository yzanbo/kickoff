import { useLayoutEffect, useRef, useState } from "react";
import type { Project } from "@shared/projects/types";
import { saveCurrentProject, useSavedCurrentProject } from "@/features/projects/ui";
import { displayedShown, initialShown, listKeyOf, nextShownProject, runShownEvents, shownEvents, type ShownSeen, type ShownState } from "./currentProjectModel";

/**
 * サイドバーで出すプロジェクトと、利用者が選ぶ操作（決め方は currentProjectModel の nextShownProject。ここは出来事を渡し、書く値を保存に書くだけ）。
 * list = 出している並び・loaded = その並びの元が届いたか・route = 開いた画面のプロジェクト（別ウィンドウはメインのウィンドウの画面の写し）。
 * 入力が替わったら、描いた直後（画面に出る前）に出来事にして当てる。保存の値はすべてのウィンドウで同じで、このウィンドウは選んでいるものの写しを持たない
 */
export function useShownProject(list: readonly Project[], loaded: boolean, route: number | null) {
  const saved = useSavedCurrentProject() ?? null;
  const now: ShownSeen = { saved, listKey: listKeyOf(list), loaded, route };
  // 初めの状態は描く前に決める（初めの描画で並びの先頭を出してから移らないように）。初めに書く値は、描いた直後に書く
  const [first] = useState(() => runShownEvents(initialShown(route), shownEvents(null, now), { saved, list, loaded }));
  const [state, setState] = useState<ShownState>(first.state);
  const seen = useRef<ShownSeen>(now);
  const firstWrite = useRef(first.write);
  useLayoutEffect(() => {
    if (firstWrite.current !== null) {
      saveCurrentProject(firstWrite.current);
      firstWrite.current = null;
    }
    const events = shownEvents(seen.current, now);
    seen.current = now;
    if (events.length === 0) return;
    const step = runShownEvents(state, events, { saved, list, loaded });
    if (step.state.shown !== state.shown || step.state.pendingRoute !== state.pendingRoute) setState(step.state);
    if (step.write !== null) saveCurrentProject(step.write);
  });
  return {
    /** 出しているプロジェクトの ID（並びが空なら null） */
    shown: displayedShown(state, { saved, list }),
    /** 利用者が選んだ（どのウィンドウでも、並びの元が届く前でも保存に書く） */
    pick: (projectId: number) => {
      const step = nextShownProject(state, { type: "picked", projectId }, { saved, list, loaded });
      setState(step.state);
      if (step.write !== null) saveCurrentProject(step.write);
    },
  };
}
