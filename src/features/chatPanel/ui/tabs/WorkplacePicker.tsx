import { isUsableWorktree } from "@shared/foundation/workplace";
import { ChipPicker } from "@/foundation/ui/kit/ChipPicker";
import { askNewWorktree } from "@/foundation/ui/workplace/newWorktreeAsk";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { workplaceDecorLines } from "@/foundation/ui/workplace/workplaceDecor";
import { workplaceHue } from "@/foundation/ui/workplace/workplaceHue";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { newWorktreeBaseNote, WORKPLACE_SHORT_LABELS, type WorkplaceChoice } from "@/foundation/ui/workplace/workplace";

const NEW = "__new__";

/**
 * 新しいチャットの作業場所とブランチを選ぶ（並行開発のため、チャットごとに別のワークツリーで作業させられる）。
 * 見た目はチャットの見出しのブランチの印（WorktreeChip）と同じチップ（作業場所の色・「本体｜main」「WT｜ブランチ名」）に ▾ を付けたもの。
 * 「新しいワークツリー…」を選ぶとブランチ名と元を聞き、チャットを始めるときに作る
 */
export function WorkplacePicker({ projectId, value, onChange }: { projectId: number; value: WorkplaceChoice; onChange: (place: WorkplaceChoice) => void }) {
  // 選べるのは本体と、使えるワークツリーだけ（消えた・プロジェクトのフォルダがないものに送るとコアが断る）
  const list = useWorktrees(projectId);
  const worktrees = list?.filter((w) => w.main || isUsableWorktree(w));
  if (!worktrees || worktrees.length === 0) return null;
  const current = value.kind === "existing" ? value.path : value.kind === "new" ? NEW : "";
  const listed = worktrees.find((w) => (w.main ? "" : w.path) === current);

  const choose = async (next: string) => {
    if (next !== NEW) return onChange(next ? { kind: "existing", path: next } : { kind: "main" });
    const made = await askNewWorktree(projectId, { from: null, onExisting: "checkout" });
    if (made) onChange({ kind: "new", ...made });
  };

  // 選択肢（印と同じく作業場所を先に出し、ブランチを添える）と、いちばん下に新しいワークツリー
  const kindOf = (main: boolean) => WORKPLACE_SHORT_LABELS[main ? "main" : "worktree"];
  const values = [...worktrees.map((w) => (w.main ? "" : w.path)), NEW];
  const labels: Record<string, string> = Object.fromEntries(worktrees.map((w) => [w.main ? "" : w.path, `${kindOf(w.main)}｜${worktreeLabel(w)}`]));
  labels[NEW] = value.kind === "new" ? `新しい WT｜${value.branch}` : "＋ 新しいワークツリー…";
  const kind = value.kind === "new" ? "新しい WT" : kindOf(!listed || listed.main);
  const name = value.kind === "new" ? value.branch : listed ? worktreeLabel(listed) : "";
  // 新しいワークツリーは選んだ元、いまあるものはチャットの見出しのチップと同じ行（元のブランチの様子・実行環境）
  const newBase = value.kind === "new" ? newWorktreeBaseNote(value.base) : null;
  const notes = value.kind === "new" ? (newBase ? [newBase] : []) : workplaceDecorLines(projectId, current || null, list);
  return (
    <ChipPicker
      className="worktree-chip"
      hue={workplaceHue(projectId, { key: value.kind === "new" ? `new:${value.branch}` : current }, worktrees)}
      kind={kind}
      name={name}
      tip={[`作業場所: ${value.kind === "new" ? "新しいワークツリー" : listed && !listed.main ? "ワークツリー" : "本体"}${name ? `（ブランチ: ${name}）` : ""}`, ...notes, "押すと選び直せます"].join("\n")}
      menuTitle="作業場所とブランチ"
      values={values}
      labels={labels}
      value={current}
      onPick={(next) => void choose(next)}
    />
  );
}
