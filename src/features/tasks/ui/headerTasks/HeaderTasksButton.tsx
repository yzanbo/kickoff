import "./HeaderTasksButton.css";
import { ClipboardList } from "lucide-react";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { useCommandHandler } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { HeaderTasksPopover } from "./HeaderTasksPopover";
import { headerTasksCommand, headerTasksShown, headerTasksToggles } from "./headerTasksKeys";

/**
 * ボタンが利用者に見えているか。最大表示したツールパネルの裏では、真ん中の画面（main）の高さが 0 になるだけで中のボタンは「ある」と出るので、高さも見る。
 * スクロールで見出しが隠れているだけなら見えているとする（一覧は画面の中に収まって出る。キーを押して何も起きないほうが困る）
 */
const isButtonShown = (el: HTMLElement | null): boolean => el !== null && el.checkVisibility() && el.closest("main")?.clientHeight !== 0;

/** 見出しの、タスクの一覧を開くボタン（共通のプロジェクトはタスクを持たないので出さない）。プロジェクトを替えたら閉じて、開いた完了・取消も戻す（key） */
export function HeaderTasksButton({ project }: { project: Project }) {
  return isCommonProject(project) ? null : <HeaderTasksControl key={project.id} projectId={project.id} />;
}

function HeaderTasksControl({ projectId }: { projectId: number }) {
  const { open, setOpen, anchor, close } = usePopover();
  // 閉じるキー・×・外側のクリック・もう一度押したとき。中にピントがあるときだけボタンへ戻す（外側の入力欄・埋め込みブラウザを押したときは奪わない）
  const dismiss = () => {
    const active = document.activeElement;
    const button = anchor.current;
    if (active?.closest(".header-tasks-popover")) button?.focus();
    // 上に出した ⌘K などの中を押して閉じたとき（外側のクリック）: ダイアログは閉じるとピントを元の行へ戻すが、その行はもうないので、失われたらボタンへ
    else active?.closest("dialog")?.addEventListener("close", () => document.activeElement === document.body && button?.focus(), { once: true });
    close();
  };
  const toggle = () => (open ? dismiss() : setOpen(true));
  useCommandHandler(headerTasksToggles, toggle);
  useCommandHandler(headerTasksShown, () => isButtonShown(anchor.current));
  return (
    <>
      <IconButton
        ref={anchor}
        icon={ClipboardList}
        iconSize={15}
        label="タスク"
        className="header-tasks-button"
        command={headerTasksCommand.value}
        active={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      />
      {open && <HeaderTasksPopover projectId={projectId} anchor={anchor} onDismiss={dismiss} onClose={close} />}
    </>
  );
}
