// 見出しの右端のボタンの一覧（AllStateChats）をプロジェクトごとに分ける純粋な関数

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
