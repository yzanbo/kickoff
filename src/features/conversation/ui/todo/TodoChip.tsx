import "./TodoChip.css";
import { AlertTriangle, CheckCircle2, CircleDashed, EyeOff, ListChecks, ListTodo, MessageSquare } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { todoSignature, todoVisibility, type TodoGroup, type TodoItem } from "@shared/chat/todoList";
import { cx } from "@/foundation/ui/lib/cx";
import { formatMessageTime } from "@/foundation/ui/lib/time";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { showToast } from "@/foundation/ui/kit/toast";
import { chatsApi, ChipWord, ComposerChip, useOptionalTimelineNav } from "@/features/chat/ui";
import { appendToDraft } from "@/features/composer/ui";
import { storage } from "@/features/conversation/ui/storage";
import { todoList } from "./selectors";
import { askToFixPrompt, resolutionTarget, todoChipSummary } from "./todoChipModel";
import { TodoRow } from "./TodoRow";

/**
 * チャット欄の上の「ToDo 2/5」。エージェントが付けた作業の一覧の進み具合を出し、押すと一覧が開く。
 * 取りやめ（cancelled）は分母・分子から外し、できなかった項目（failed）やその持ち越しがあれば ⚠ を作業中の文より先に出す。
 * 持ち越しだけが残ったときも「⚠ 前の作業で N 件」を出し、手で「直すよう頼む」「できたにする」「戻す」「隠す」を行える
 */
/** 指示の一覧から引く、まとまりの見出しの指示（指示の一覧 promptList の byId を受ける） */
type PromptsById = ReadonlyMap<number, { id: number; label: string; at: string }>;

/** 手動操作をコアへ送り、失敗時はトーストで知らせる（React Compiler が try/finally を最適化できないためコンポーネント外に置く） */
async function sendTodoResolutions(
  chatId: number,
  targets: ReturnType<typeof resolutionTarget>[],
  setSubmitting: (active: boolean) => void,
  afterSuccess?: () => void,
): Promise<void> {
  setSubmitting(true);
  try {
    await chatsApi.resolveTodos(chatId, targets);
    afterSuccess?.();
  } catch (error) {
    showToast(errorMessage(error));
  } finally {
    setSubmitting(false);
  }
}

export function TodoChip({ chatId, prompts, busy = false }: { chatId: number; prompts: PromptsById; busy?: boolean }) {
  const list = todoList.useFor(chatId);
  const [hidden, setHidden] = useSetting(storage.settings.todoHidden(chatId));
  const [submitting, setSubmitting] = useState(false);
  const popover = usePopover();
  const staleFold = useFold("composer", "todo-stale", { defaultOpen: false });
  const historyFold = useFold("composer", "todo-history", { defaultOpen: false });
  const visibility = todoVisibility(list, hidden);
  if (visibility === "hidden") return null;

  const summary = todoChipSummary(list, visibility);
  const finished = visibility === "done";
  const carriedOnly = visibility === "carried";

  const submitResolutions = (targets: ReturnType<typeof resolutionTarget>[], afterSuccess?: () => void) => {
    if (submitting || targets.length === 0) return;
    void sendTodoResolutions(chatId, targets, setSubmitting, afterSuccess);
  };

  const handleAskFix = (todo: TodoItem) => {
    appendToDraft(chatId, askToFixPrompt(todo.content), [], { flash: true });
    popover.close();
  };
  const handleMarkDone = (todo: TodoItem) => void submitResolutions([resolutionTarget(todo, "done")]);
  const handleRevert = (todo: TodoItem) => void submitResolutions([resolutionTarget(todo, "reverted")]);
  const handleHide = () => {
    if (!summary.hasWarning) {
      setHidden(todoSignature(list.items));
      popover.close();
      return;
    }
    if (busy) return;
    void submitResolutions(
      summary.warningItems.map((t) => resolutionTarget(t, "hidden")),
      () => {
        if (!carriedOnly) setHidden(summary.remainingSignatureAfterHide);
        popover.close();
      },
    );
  };

  return (
    <ComposerChip
      popover={popover}
      chip={
        carriedOnly ? (
          <span className="todo-chip">
            <AlertTriangle size={14} className="chip-icon todo-warn-icon" aria-hidden />
            <span className="todo-warn">{summary.warnText}</span>
          </span>
        ) : (
          <span className={cx("todo-chip", finished && "finished")}>
            {finished ? <CheckCircle2 size={14} className="chip-icon" aria-hidden /> : <ListTodo size={14} className="chip-icon" aria-hidden />}
            <span>
              <ChipWord>ToDo </ChipWord>
              {summary.done}/{summary.total}
            </span>
            {summary.warnText && (
              <span className="todo-warn">
                {" · "}
                <AlertTriangle size={13} className="todo-warn-icon" aria-hidden />
                {summary.warnText}
              </span>
            )}
            {summary.current && <span className="chip-running chip-detail todo-current"> · {summary.current.activeForm ?? summary.current.content}</span>}
          </span>
        )
      }
      title={carriedOnly ? "前の作業でできなかった ToDo があります" : finished ? "ToDo の一覧（いまの作業はすべて完了）" : "ToDo の一覧"}
      label="ToDo"
    >
      {() => {
        // 一覧の中身は開いているときだけ作る
        const historyCount = list.history.reduce((n, g) => n + g.items.length, 0);
        const showCurrentHeading = list.carriedFailed.length > 0 || list.stale.length > 0 || historyCount > 0 || Boolean(list.explanation);
        return (
          <>
            {!carriedOnly && (
              <>
                {showCurrentHeading && (
                  <div className="todo-section-label" title={list.explanation || undefined}>
                    いまの作業
                  </div>
                )}
                {list.items.map((t) => (
                  <TodoRow
                    key={t.key}
                    todo={t}
                    busy={busy}
                    submitting={submitting}
                    onAskFix={handleAskFix}
                    onMarkDone={handleMarkDone}
                    onRevert={handleRevert}
                  />
                ))}
              </>
            )}
            {list.carriedFailed.length > 0 && (
              <>
                <div className="todo-section-label todo-section-warn">前の作業でできなかったもの</div>
                {list.carriedFailed.map((t) => (
                  <TodoRow
                    key={t.key}
                    todo={t}
                    busy={busy}
                    submitting={submitting}
                    onAskFix={handleAskFix}
                    onMarkDone={handleMarkDone}
                  />
                ))}
              </>
            )}
            {list.stale.length > 0 && (
              <FoldSection
                look={FOLD_ROW}
                icon={CircleDashed}
                label="前の作業から残っているもの"
                count={list.stale.length}
                open={staleFold.open}
                onToggle={staleFold.toggle}
                indent={false}
                wrapClassName="composer-archived todo-fold"
                title="完了にならないまま、しばらく触られていない ToDo（AI が完了にし忘れたものが多い）。数には入れません"
              >
                {list.stale.map((t) => (
                  <TodoRow key={t.key} todo={t} />
                ))}
              </FoldSection>
            )}
            {historyCount > 0 && (
              <FoldSection
                look={FOLD_ROW}
                icon={ListChecks}
                label="これまでの ToDo"
                count={list.history.length}
                title={`これまでに完了・取りやめ・片付けた ToDo ${historyCount} 件を、付けたときの指示ごとにまとめています（件数は指示の数）`}
                open={historyFold.open}
                onToggle={historyFold.toggle}
                indent={false}
                wrapClassName="composer-archived todo-fold"
              >
                <TodoHistory
                  groups={list.history}
                  prompts={prompts}
                  busy={busy}
                  submitting={submitting}
                  onRevert={handleRevert}
                  onJump={popover.close}
                />
              </FoldSection>
            )}
            <div className="todo-actions">
              <button
                type="button"
                className="link-button"
                disabled={summary.hasWarning && (busy || submitting)}
                title={
                  summary.hasWarning && busy
                    ? "作業中は変更できません"
                    : "この ToDo の一覧をチャット欄の上に出さない（エージェントが新しい一覧を書いたら、また出します）"
                }
                onClick={handleHide}
              >
                <EyeOff size={13} aria-hidden />
                この一覧を隠す
              </button>
            </div>
          </>
        );
      }}
    </ComposerChip>
  );
}

/**
 * これまでの ToDo: 付けたときの指示ごとのまとまり（新しい指示が先）を、開閉できる見出しで並べる。
 * 初めはいちばん新しいまとまりだけを開き、ほかは見出しだけの履歴にする。手で完了・隠した項目には「戻す」を出す
 */
function TodoHistory({
  groups,
  prompts,
  busy,
  submitting,
  onRevert,
  onJump,
}: {
  groups: TodoGroup[];
  prompts: PromptsById;
  busy: boolean;
  submitting: boolean;
  onRevert: (todo: TodoItem) => void;
  onJump: () => void;
}) {
  const timeline = useOptionalTimelineNav();
  const [open, setOpen] = useState<ReadonlySet<number | null>>(() => new Set(groups.slice(0, 1).map((g) => g.promptId)));
  const toggle = (id: number | null) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <>
      {groups.map((g) => {
        const prompt = g.promptId === null ? undefined : prompts.get(g.promptId);
        const label = prompt?.label.split("\n")[0] ?? "最初の指示より前";
        const isOpen = open.has(g.promptId);
        return (
          <div key={g.promptId ?? "none"} className={cx("todo-group", isOpen && "open")}>
            <div className="todo-group-head">
              <button
                type="button"
                className="todo-group-toggle"
                aria-expanded={isOpen}
                title={prompt ? `${isOpen ? "たたむ" : "開く"}: ${prompt.label}` : undefined}
                onClick={() => toggle(g.promptId)}
              >
                <Chevron open={isOpen} />
                <span className="todo-group-text">{label}</span>
                <span className="todo-group-count">{g.items.length}</span>
                {prompt && <time className="todo-group-time">{formatMessageTime(prompt.at)}</time>}
              </button>
              {prompt && timeline && (
                <IconButton
                  icon={MessageSquare}
                  iconSize={13}
                  size="sm"
                  className="todo-group-jump"
                  label="この指示へ移る"
                  onClick={() => {
                    onJump();
                    timeline.jumpTo(prompt.id);
                  }}
                />
              )}
            </div>
            <Collapse open={isOpen}>
              <div className="todo-group-items">
                {g.items.map((t) => (
                  <TodoRow key={t.key} todo={t} busy={busy} submitting={submitting} onRevert={onRevert} />
                ))}
              </div>
            </Collapse>
          </div>
        );
      })}
    </>
  );
}
