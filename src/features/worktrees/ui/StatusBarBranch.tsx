import { GitBranch } from "lucide-react";
import { open } from "@/foundation/ui/navigation/open";
import { useMainBranch } from "@/foundation/ui/workplace/useWorkplace";

/** ステータスバーの、いまのプロジェクト（本体）のブランチ（全プロジェクトの画面では出さない） */
export function StatusBarBranch({ projectId }: { projectId: number | undefined }) {
  return projectId === undefined ? null : <MainBranch projectId={projectId} />;
}

/** VS Code の左下と同じ。押すとツールパネルで変更を開く */
function MainBranch({ projectId }: { projectId: number }) {
  const branch = useMainBranch(projectId);
  if (!branch) return null;
  return (
    <button
      type="button"
      className="status-bar-button status-bar-branch"
      title={`ブランチ（本体）: ${branch}\n押すとツールパネルで変更を開きます`}
      onClick={() => open({ kind: "projectView", projectId, view: "changes" })}
    >
      <GitBranch size={13} aria-hidden /> {branch}
    </button>
  );
}
