// モデルと作業場所ごとに Claude Code の設定を聞く店（既定の深さ・ultracode を使えるか）の key

/** 聞く先（worktree を省くと本体、model の null はモデルを決めていない） */
export interface ModelPlace {
  projectId: number;
  model: string | null;
  worktree?: string;
}

/** 店の key（どの項目にも改行は入らない） */
export const modelPlaceKey = ({ projectId, model, worktree }: ModelPlace): string => `${projectId}\n${model ?? ""}\n${worktree ?? ""}`;

/** key から聞く先を戻す */
export function modelPlaceOf(key: string): ModelPlace {
  const [projectId, model, worktree] = key.split("\n");
  return { projectId: Number(projectId), model: model || null, worktree: worktree || undefined };
}
