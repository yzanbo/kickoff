// 「AI に渡す」の「新しいチャットで始める」: 作業場所を選んで、文と添付を入れた新しいチャットのタブを開く（送るのは自分で）
import type { Attachment, GitHubLink } from "@shared/chat/types";
import { isUsableWorktree } from "@shared/foundation/workplace";
import { worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/windowBus";
import { choose } from "@/foundation/ui/kit/ask";
import { panelKey } from "@/features/panel/ui";
import type { NewChatDraft } from "@/features/composer/ui";
import { openDraft, openNewChat } from "@/features/chatPanel/ui/drafts/panelDrafts";
import { askNewWorktreeBranch } from "@/foundation/ui/workplace/WorkplacePicker";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";

/** 作業場所を選ぶ（新しいワークツリー / 本体 / いまあるワークツリー）。やめたら null。branch は新しいワークツリーの名前の案 */
export async function chooseWorkplace(projectId: number, branch: string): Promise<WorkplaceChoice | null> {
  const worktrees = (await worktreeSource().list(projectId).catch(() => [])).filter((w) => !w.main && isUsableWorktree(w) && w.branch);
  const picked = await choose({
    title: "どこで作業しますか",
    message: "ほかのチャットと並行して進めるなら、新しいワークツリーがおすすめです（ファイルがぶつかりません）。",
    choices: [
      { value: "new", label: "新しいワークツリー", primary: true },
      { value: "main", label: "本体" },
      ...(worktrees.length > 0 ? [{ value: "existing", label: "いまあるワークツリー…" }] : []),
    ],
  }).then((r) => r?.value ?? null);
  if (picked === "main") return { kind: "main" };
  if (picked === "new") {
    const name = await askNewWorktreeBranch(projectId, branch);
    return name ? { kind: "new", branch: name } : null;
  }
  if (picked !== "existing") return null;
  const path = await choose({
    title: "どのワークツリーで作業しますか",
    choices: worktrees.map((w) => ({ value: w.path, label: w.branch ?? w.path })),
  }).then((r) => r?.value ?? null);
  return path ? { kind: "existing", path } : null;
}

/**
 * 文と添付を入れた新しいチャットのタブを、プロジェクトのチャットのパネルに開く（画面に出ていなければ、その画面へ移る）。
 * link は作るチャットに結び付ける issue・PR（text が空なら入力欄は空のまま。チェックアウトのあとの「ここで新しいチャット」）。
 * task は送ったらつなぐタスク（タスクの「＋」。文も作業場所も選ばずに、入力欄が空のタブを開く）。
 * 別ウィンドウ（DB クライアントなど）の中からは、メインのウィンドウに頼む
 */
export function openSeededChat(projectId: number, place: WorkplaceChoice, seed: { text: string; attachments?: Attachment[]; link?: GitHubLink | null; task?: SeedTask | null }) {
  if (parsePopout(location.hash)) {
    postToMainWindow("openSeededChat", { projectId, place, text: seed.text, attachments: seed.attachments ?? [], link: seed.link ?? null, task: seed.task ?? null });
    return;
  }
  const panel = panelKey("kanban", projectId);
  const target = { projectId, ...(place.kind === "existing" ? { worktree: place.path } : {}) };
  // 文のない新しいチャット（タスクの「＋」）は、送信待ちから始めたときの案内（seed）を出さず、つなぐタスクだけを中身に入れる
  const key =
    seed.task && seed.text === "" && !seed.link && place.kind !== "new"
      ? openNewChat(panel, target, undefined, { task: seed.task })
      : openNewChat(
          panel,
          target,
          {
            text: seed.text,
            attachments: seed.attachments ?? [],
            ...(seed.link ? { github: seed.link } : {}),
            ...(place.kind === "new" ? { newWorktreeBranch: place.branch } : {}),
          },
          seed.task ? { task: seed.task } : {},
        );
  openDraft({ panel, key });
}

/** 送ったらつなぐタスク（下書きの task） */
type SeedTask = NonNullable<NewChatDraft["task"]>;
