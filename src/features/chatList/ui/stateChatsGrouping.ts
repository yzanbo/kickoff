// 状態ごとのチャット（すべてのプロジェクトのポップオーバー AllStateChats・⌘⇧A）のまとめ方の選択肢と、プロジェクトごとに分ける純粋な関数

/** まとめ方（state = 状態ごとだけ / project = プロジェクトの見出しの下を状態ごとに分ける） */
export const STATE_CHATS_GROUPINGS = ["state", "project"] as const;
export type StateChatsGrouping = (typeof STATE_CHATS_GROUPINGS)[number];
export const STATE_CHATS_GROUPING_LABELS: Record<StateChatsGrouping, string> = { state: "状態ごと", project: "プロジェクトごと" };

/** プロジェクトの見出しの右に添える、状態ごとの数（「作業中 1・未読 3」。並びは渡した順 = 状態の急ぐ順） */
export const stateCountsLabel = (groups: readonly { label: string; count: number }[]) => groups.map((g) => `${g.label} ${g.count}`).join("・");

/** 分けた 1 つのプロジェクトと、その中のもの */
export interface ProjectGroup<P, T> {
  project: P;
  items: T[];
}

/**
 * items をプロジェクトごとに分ける。並びは渡した projects の順（サイドバーの並び。状態が変わっても動かさないため）で、
 * 中のものは渡した順のまま。中のないプロジェクトと、projects にないプロジェクトのものは出さない
 */
export function groupByProject<P extends { id: number }, T>(items: readonly T[], projectIdOf: (item: T) => number, projects: readonly P[]): ProjectGroup<P, T>[] {
  const byProject = new Map<number, T[]>();
  for (const item of items) {
    const id = projectIdOf(item);
    const list = byProject.get(id);
    if (list) list.push(item);
    else byProject.set(id, [item]);
  }
  return projects.flatMap((project) => {
    const list = byProject.get(project.id);
    return list ? [{ project, items: list }] : [];
  });
}
