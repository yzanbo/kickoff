// ゴミ箱の種類 reset_commits（履歴のリセットで外れたコミットの控え。戻すとそれを指すブランチを作り直す）の行の描き方
import { GitCommitHorizontal } from "lucide-react";
import type { TrashKindView } from "@/features/trash/ui";

export const resetCommitsTrashKind: TrashKindView = { kind: "reset_commits", icon: () => GitCommitHorizontal };
