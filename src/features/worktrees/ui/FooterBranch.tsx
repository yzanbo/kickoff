import { GitBranch } from "lucide-react";
import { open } from "@/foundation/ui/navigation/open";
import { useMainBranch } from "@/foundation/ui/workplace/useWorkplace";

/** 下の帯の、いまのプロジェクト（本体）のブランチ（全プロジェクトの画面では出さない） */
export function FooterBranch({ projectId }: { projectId: number | undefined }) {
  return projectId === undefined ? null : <MainBranch projectId={projectId} />;
}

/** VS Code の左下と同じ。押すと右サイドバーで変更を開く */
function MainBranch({ projectId }: { projectId: number }) {
  const branch = useMainBranch(projectId);
  if (!branch) return null;
  return (
    <button
      type="button"
      className="footer-button footer-branch"
      title={`ブランチ（本体）: ${branch}\n押すと右サイドバーで変更を開きます`}
      onClick={() => open({ kind: "projectView", projectId, view: "changes" })}
    >
      <GitBranch size={13} aria-hidden /> {branch}
    </button>
  );
}
