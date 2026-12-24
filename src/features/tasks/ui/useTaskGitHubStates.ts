import { errorMessage } from "@shared/foundation/errors";
import type { TaskGitHubLink } from "@shared/tasks/githubLinks";
import type { TaskDetail } from "@shared/tasks/types";
import { useQuery } from "@/foundation/ui/query";
import { useGitHubWrites } from "@/features/github/ui";
import { tasksApi } from "./api";
import { githubHeadMarks, githubLinkOpenMode, githubLinkRowView, githubRecheckInterval, isLinkedRepo, type GitHubHeadMark, type GitHubLinkRowView } from "./taskGitHubModel";

/** 1 件の行に渡すもの（otherRepo = 連携先と違うリポジトリのもの） */
export interface TaskGitHubRow {
  view: GitHubLinkRowView;
  inKickoff: boolean;
  otherRepo: boolean;
}

/**
 * 紐づけた PR・Issue の題名・状態・ブランチ（1 件の画面の「GitHub」の欄と、タスク関連ウィンドウの一覧）。見せているとき（enabled）だけ、開いたとき・ウィンドウに
 * 戻ったとき・紐づけを変えたとき・このウィンドウでマージや閉じるなどをしたあとに GitHub に聞く（コアが 10 秒まで待つ）。CI が途中か、衝突をまだ計算している間は、
 * ウィンドウが前にある間だけ 1 分ごとにも聞く。聞き直す間は前の状態を出したまま
 */
export function useTaskGitHubStates(projectId: number, detail: TaskDetail, enabled: boolean): { rowOf: (link: TaskGitHubLink) => TaskGitHubRow; head: GitHubHeadMark[] } {
  const { number } = detail.task;
  const links = detail.github_links;
  const writes = useGitHubWrites(projectId);
  // キーに紐づけの ID を入れ、足した・外したら聞き直す
  const states = useQuery(
    links.length > 0 ? ["tasks.githubStates", projectId, number, writes, links.map((l) => l.id).join(",")] : null,
    (signal) => tasksApi("GET /api/projects/:projectId/tasks/:number/github-states", { params: { projectId, number } }, { signal }),
    { enabled, refetchOnFocus: true, keepPrevious: true, interval: (data) => githubRecheckInterval(data?.states), pauseWhenBlurred: true },
  );
  const failure = states.error ? errorMessage(states.error) : null;
  const stateOf = (link: TaskGitHubLink) => states.data?.states.find((s) => s.id === link.id);
  return {
    rowOf: (link) => ({
      view: githubLinkRowView(stateOf(link), states.loading, failure),
      inKickoff: githubLinkOpenMode(link, states.data?.linked, stateOf(link)) === "kickoff",
      otherRepo: !isLinkedRepo(link, states.data?.linked),
    }),
    // 外した紐づけの前の答えは数えない
    head: githubHeadMarks(links.flatMap((link) => stateOf(link) ?? [])),
  };
}
