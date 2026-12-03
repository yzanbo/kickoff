import { isUsableWorktree } from "@shared/foundation/workplace";
import { ChipPicker } from "@/foundation/ui/kit/ChipPicker";
import { prompt } from "@/foundation/ui/kit/ask";
import { useWorktrees, worktreeSource } from "./worktreesStore";
import { workplaceHue } from "./workplaceHue";
import { worktreeLabel } from "./WorktreePicker";
import { WORKPLACE_SHORT_LABELS, type WorkplaceChoice } from "./workplace";

const NEW = "__new__";

/**
 * 新しいワークツリーのブランチ名を聞く（作業場所の選択と、作業中の作業場所に送るときの確かめで共通。initial は初めに入れておく名前）。やめたら null。
 * やりたいことを書いて「AI で提案」を押すと、ブランチ名の案を AI に作ってもらえる
 */
export function askNewWorktreeBranch(projectId: number, initial?: string): Promise<string | null> {
  return prompt({
    title: "新しいワークツリーで始める",
    initial,
    message: "いまのコミットから新しいブランチを作り、別のフォルダで作業します。ほかのチャットと並行して進めても、ファイルがぶつかりません（本体の node_modules も写すので、すぐ動かせます）。",
    label: "ブランチの名前",
    placeholder: "例: feature/login",
    confirmLabel: "決める",
    assist: {
      label: "ワークツリーでやりたいこと（AI がブランチ名を提案します）",
      placeholder: "例: ログイン画面を作り、セッションが切れたらログインに戻す",
      buttonLabel: "AI で提案",
      suggest: (summary) => worktreeSource().suggestBranches(projectId, summary),
    },
  }).then((r) => r?.value ?? null);
}

/**
 * 新しいチャットの作業場所とブランチを選ぶ（並行開発のため、チャットごとに別のワークツリーで作業させられる）。
 * 見た目はチャットの見出しのブランチの印（WorktreeChip）と同じチップ（作業場所の色・「本体｜main」「WT｜ブランチ名」）に ▾ を付けたもの。
 * 「新しいワークツリー…」を選ぶとブランチ名を聞き、チャットを始めるときに作る
 */
export function WorkplacePicker({ projectId, value, onChange }: { projectId: number; value: WorkplaceChoice; onChange: (place: WorkplaceChoice) => void }) {
  // 選べるのは本体と、使えるワークツリーだけ（消えた・プロジェクトのフォルダがないものに送るとコアが断る）
  const worktrees = useWorktrees(projectId)?.filter((w) => w.main || isUsableWorktree(w));
  if (!worktrees || worktrees.length === 0) return null;
  const current = value.kind === "existing" ? value.path : value.kind === "new" ? NEW : "";
  const listed = worktrees.find((w) => (w.main ? "" : w.path) === current);

  const choose = async (next: string) => {
    if (next !== NEW) return onChange(next ? { kind: "existing", path: next } : { kind: "main" });
    const branch = await askNewWorktreeBranch(projectId);
    if (branch) onChange({ kind: "new", branch });
  };

  // 選択肢（印と同じく作業場所を先に出し、ブランチを添える）と、いちばん下に新しいワークツリー
  const kindOf = (main: boolean) => WORKPLACE_SHORT_LABELS[main ? "main" : "worktree"];
  const values = [...worktrees.map((w) => (w.main ? "" : w.path)), NEW];
  const labels: Record<string, string> = Object.fromEntries(worktrees.map((w) => [w.main ? "" : w.path, `${kindOf(w.main)}｜${worktreeLabel(w)}`]));
  labels[NEW] = value.kind === "new" ? `新しい WT｜${value.branch}` : "＋ 新しいワークツリー…";
  const kind = value.kind === "new" ? "新しい WT" : kindOf(!listed || listed.main);
  const name = value.kind === "new" ? value.branch : listed ? worktreeLabel(listed) : "";
  return (
    <ChipPicker
      className="worktree-chip"
      hue={workplaceHue(projectId, { key: value.kind === "new" ? `new:${value.branch}` : current }, worktrees)}
      kind={kind}
      name={name}
      tip={`作業場所: ${value.kind === "new" ? "新しいワークツリー" : listed && !listed.main ? "ワークツリー" : "本体"}${name ? `（ブランチ: ${name}）` : ""}（押すと選び直す）`}
      menuTitle="作業場所とブランチ"
      values={values}
      labels={labels}
      value={current}
      onPick={(next) => void choose(next)}
    />
  );
}
