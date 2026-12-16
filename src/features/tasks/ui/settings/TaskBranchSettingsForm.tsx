import { TaskBranchSettingsFields } from "./TaskBranchSettingsFields";

/** プロジェクト設定（⚙）「タスク」節の先頭に置く「ブランチ名の接頭辞」欄（共通プロジェクトでは表示しない） */
export function TaskBranchSettingsForm({ projectId }: { projectId: number }) {
  return (
    <section className="section">
      <h2>ブランチ名の接頭辞</h2>
      <p className="muted small">
        「新しいワークツリー」で初めに表示する接頭辞と、［AI に考えてもらう］で AI が接頭辞を変えられるかをプロジェクトごとに決めます（タスク詳細のブランチ欄の左端から今回分だけ選び直すこともできます）。
      </p>
      <TaskBranchSettingsFields projectId={projectId} />
    </section>
  );
}
