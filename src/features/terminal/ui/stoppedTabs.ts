// コアが外の都合で止めたシェル（ワークツリーを消した）のタブを閉じる。どの窓も SSE を受けるので、窓ごとに自分の欄のタブを閉じる
// （別ウィンドウに出したターミナルは PopoutTerminal が自分の窓を閉じる）
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onServerEvent } from "@/foundation/ui/api/events";
import { closeTabsWhere } from "@/features/panel/ui";

/** 止めたシェルのタブを、この窓の下のパネル（どの範囲のものも）から閉じる（確認の言葉が「閉じる」なので、「終了しました」のまま残さない） */
function useCloseStoppedTabs() {
  useEffect(
    () =>
      onServerEvent("terminals_stopped", ({ keys }) => {
        closeTabsWhere("bottom", (t) => t.kind === "terminal" && keys.includes(t.key));
      }),
    [],
  );
}

export const stoppedTabsHost: AppHost = { id: "terminalStoppedTabs", windows: "both", useEffect: useCloseStoppedTabs };
