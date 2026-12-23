// 消えたあとで控えを合わせられない状況: 控えに入れた直後にブランチの先が進み、控えの参照ももう書けない
import fs from "node:fs";
import path from "node:path";
import { gitIn } from "@/foundation/core/testing/gitRepo";

/** 上の状況を起こす Git のフックを置き、進んだ先の番号を返す */
export function breakTrashCopyOf(repo: string, branches: readonly string[]): string {
  const next = gitIn(repo)("commit-tree", "main^{tree}", "-p", "main", "-m", "直前に足した").trim();
  const hook = [
    "#!/bin/sh",
    '[ "$1" = committed ] || exit 0',
    "while read -r old new ref; do",
    '  case "$ref" in refs/kickoff/trash/*) ;; *) continue ;; esac',
    `  for b in ${branches.join(" ")}; do`,
    `    [ "$(git rev-parse -q --verify "refs/heads/$b")" = "$new" ] && git update-ref "refs/heads/$b" ${next} && : > "${repo}/.git/$ref.lock"`,
    "  done",
    "done",
    "exit 0",
  ];
  fs.mkdirSync(path.join(repo, ".git/hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git/hooks/reference-transaction"), hook.join("\n"), { mode: 0o755 });
  return next;
}
