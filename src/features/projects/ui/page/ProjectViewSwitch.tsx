import { useMemo } from "react";
import { useCommandHandler } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { stepItem } from "@/foundation/ui/kit/list/useRovingList";
import { navigate, type ProjectViewId } from "@/foundation/ui/navigation/router";
import { availableProjectViews } from "@/features/projects/ui/projectViews";
import { useIsCommonProject } from "@/features/projects/ui/currentProject";
import { switchViewCommand, viewSwitches } from "./viewSwitchKeys";

/**
 * 見出しの歯車の右の、真ん中の画面（ボード・チャット）の切り替え。画面の表の真ん中に置ける画面を並べる
 * （ほかの画面はツールパネルで開く）。数は付けない（状態ごとの数は同じ行の右に出ている）
 */
export function ProjectViewSwitch({ projectId, tab }: { projectId: number; tab: ProjectViewId }) {
  const common = useIsCommonProject(projectId);
  const views = useMemo(() => availableProjectViews("center", common), [common]);
  // ボードとチャットの切り替えのキー（既定はない）: 並びの次の画面へ（端では先頭へ戻るので、2 つなら行き来する）
  const next = stepItem(views.map((v) => v.id), tab, 1);
  useCommandHandler(viewSwitches, () => {
    if (next === null) return false;
    navigate({ name: "project", id: projectId, tab: next });
  });
  return (
    <div className="project-view-switch" role="tablist" aria-label="画面の切り替え">
      {views.map((v) => (
        <IconButton
          key={v.id}
          icon={v.icon}
          iconSize={15}
          label={v.tip ?? v.label}
          role="tab"
          aria-selected={tab === v.id}
          active={tab === v.id}
          // 切り替えのキーで移る先（次の画面）のボタンにだけ、そのキーを添える
          command={v.id === next ? switchViewCommand.value : null}
          onClick={() => navigate({ name: "project", id: projectId, tab: v.id })}
        />
      ))}
    </div>
  );
}
