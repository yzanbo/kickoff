// プロジェクトをゴミ箱に入れる確かめで、そのプロジェクトに AI に見せないノートがあるときだけ「残す（初め）/ プロジェクトと一緒に消す」を聞く
// （projects の拡張点 projectTrashChoices に ui/contributes.ts が入れる。選んだ値はゴミ箱の行に持ち、本当に消すときにコアの notes が読む）
import { PROJECT_TRASH_AI_HIDDEN, PROJECT_TRASH_AI_HIDDEN_KEY, PROJECT_TRASH_AI_HIDDEN_LABELS, type ProjectTrashAiHidden } from "@shared/notes/areas";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import type { ProjectTrashChoice } from "@/features/projects/ui";
import { notesApi } from "./api";
import { AI_HIDDEN_NOTES_LABEL } from "./aiHiddenNotes";

const KEEP: ProjectTrashAiHidden = "keep";

export const aiHiddenProjectTrashChoice: ProjectTrashChoice = {
  key: PROJECT_TRASH_AI_HIDDEN_KEY,
  ask: async (project) => {
    const list = await notesApi("GET /api/projects/:projectId/notes", { params: { projectId: project.id }, query: { area: "ai_hidden" } });
    if (!list.exists || list.entries.length === 0) return null;
    return {
      select: { label: AI_HIDDEN_NOTES_LABEL, options: PROJECT_TRASH_AI_HIDDEN.map((value) => ({ value, label: PROJECT_TRASH_AI_HIDDEN_LABELS[value] })), initial: KEEP },
      message: `このプロジェクトには ${AI_HIDDEN_NOTES_LABEL}があります。残すと、プロジェクトが消えたあともフォルダは Kickoff のデータのフォルダに残ります。一緒に消すと、${TRASH_KEEP_DAYS} 日たってプロジェクトが消えるとき（ゴミ箱の「今すぐ消す」も）に一緒に消えます（それまでにプロジェクトを戻せば、${AI_HIDDEN_NOTES_LABEL}も戻ります）。`,
    };
  },
};
