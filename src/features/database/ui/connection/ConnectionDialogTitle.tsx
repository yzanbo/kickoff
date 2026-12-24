import { useProjects } from "@/features/projects/ui";

/**
 * 接続を作る・直す・取り込む・写すダイアログの題名。どのプロジェクトの接続かを後ろに添える
 * （殻に出すダイアログで、書きかけの間はほかのプロジェクトの画面へ移っても残るので、後ろの画面からは分からない）。
 * particle: 名前の後ろに付ける助詞（写す先なら「へ」）
 */
export function ConnectionDialogTitle({ projectId, title, particle = "" }: { projectId: number; title: string; particle?: string }) {
  const name = useProjects().projectName(projectId);
  return (
    <h2 className="app-dialog-title">
      {title}
      {name && `（${name}${particle && ` ${particle}`}）`}
    </h2>
  );
}
