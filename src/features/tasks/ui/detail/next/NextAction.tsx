import "./NextAction.css";
import { useState, type CSSProperties } from "react";
import type { SideCounts } from "@shared/tasks/findingHome";
import { taskFolderPath } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { ClosingPanel } from "@/features/tasks/ui/closing/ClosingNotice";
import { taskDesignFiles, taskReviewFile } from "@/features/tasks/ui/fileTreeModel";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { refreshTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { NextWaits } from "@/features/tasks/ui/waits/NextWaits";
import { afterPress, type FrameHold } from "./frameHold";
import { checkingSideOf, nextActionOf, type NextActionInput, type NextActionView } from "./nextActionModel";
import { NextActionButtons } from "./NextActionButtons";
import { useCompact } from "./useCompact";

/** 止めている間の枠（ポップオーバーを開いたときの材料と、縮んでいたか） */
interface Held {
  input: NextActionInput;
  compact: boolean;
  /** 頼み終えて、移した状態が届くのを待っている（前のボタンが残っているので、押せなくする） */
  finishing: boolean;
}

/**
 * 「次にやること」の枠（題名のすぐ下。何の作業か・いまの様子・文・進み・次へ進めるボタンを 1 か所に。中身は nextActionModel.ts）。完了・取消では出さない。
 * 下へ流すと 1 行に縮んで上に残る（useCompact）。縮めても部品は同じまま残し、CSS で隠す（作り直すと、片付けの選びと書きかけの頼む文が消えるため）。
 * 頼むポップオーバーを開いている間と、頼む操作が終わるまでは、文・色・ボタン・縮み方を開いたときのまま止める（開いたボタンが入れ替わるか隠れると、
 * ポップオーバーが閉じるため）
 */
export function NextAction({ nav, detail, counts }: { nav: TaskNav; detail: TaskDetail; counts: Record<ReviewSide, SideCounts> }) {
  const { projectId } = nav;
  const { task } = detail;
  const notes = useNoteList(projectId, !task.folder_missing).data;
  const [held, setHeld] = useState<Held | null>(null);
  const side = checkingSideOf(task.state);
  // フォルダが見つからなければ、ファイルがあるかには触れない（「まだありません」と言うと、AI が作っていないように読めるため）
  const entries = task.folder_missing ? undefined : notes?.entries;
  const live: NextActionInput = {
    projectId,
    detail,
    counts,
    files: entries === undefined ? null : { review: side && taskReviewFile(entries, task.folder, side), ...taskDesignFiles(entries, task.folder, task.name) },
  };
  const input = held?.input ?? live;
  const view = nextActionOf(input);
  if (view === null) return null;
  const holdFrom = (compact: boolean): FrameHold => ({
    start: () => setHeld({ input: live, compact, finishing: false }),
    // 放すまでに別のポップオーバーを開いていれば、そちらで止めたままにする
    end: () => afterPress(() => setHeld((now) => (now === held ? null : now))),
    // 移した状態と作業中の印が画面に届いてから放す（先に放すと、頼む前の文か「止まっています」が一瞬出る）
    finish: () => {
      setHeld({ input, compact, finishing: true });
      void refreshTaskDetail(projectId, task.number).then(() => setHeld(null));
    },
  });
  return <Frame nav={nav} detail={detail} shown={input.detail.task} view={view} held={held} holdFrom={holdFrom} />;
}

/** 枠の見た目（shown = 描いている材料のタスク。止めている間は、いまの detail と違うことがある） */
function Frame({
  nav,
  detail,
  shown,
  view,
  held,
  holdFrom,
}: {
  nav: TaskNav;
  detail: TaskDetail;
  shown: TaskDetail["task"];
  view: NextActionView;
  held: Held | null;
  holdFrom: (compact: boolean) => FrameHold;
}) {
  const { projectId } = nav;
  const open = useOpen();
  const { frame, mark, passed, extra } = useCompact();
  const compact = held?.compact ?? passed;
  const toTop = () => frame.current?.parentElement?.scrollTo({ top: 0 });
  return (
    <>
      <div ref={mark} className="task-next-mark" style={{ height: extra }} aria-hidden />
      <div
        ref={frame}
        className="task-next"
        role="region"
        aria-label="次にやること"
        data-tone={view.tone}
        data-compact={compact ? "" : undefined}
        inert={held?.finishing}
        style={{ "--task-next-extra": `${extra}px` } as CSSProperties}
      >
        <Notice look="boxed" className="task-next-box">
          {/* 作業や番が変わった・全部済んだことを、読み上げでも伝える（文のない枠もあるので、見出しから。進みの数だけが変わったときは読まない） */}
          <div className="task-next-status" role="status">
            <div className="task-next-head">
              <strong className="task-next-title">{view.title}</strong>
              <Tag className="task-next-badge">{view.badge}</Tag>
              {view.progress !== null && (
                <span className="task-next-progress" aria-live="off">
                  {view.progress}
                </span>
              )}
            </div>
            {view.text !== null && <p className="task-next-text">{view.text}</p>}
          </div>
          {view.progress !== null && <StepProgressBar className="task-next-bar" task={shown} />}
          {/* 番やロックと関わりなく出すので、枠の文とボタンの計算（nextActionOf）には混ぜない。止めている間も、いまの待ちを出す */}
          <NextWaits nav={nav} task={detail.task} />
          {view.links.length > 0 && (
            <div className="task-next-links">
              {view.links.map(({ label, path }) => (
                <button key={path} type="button" className="link-button" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(shown.folder, path) })}>
                  {label}を開く
                </button>
              ))}
            </div>
          )}
          {view.closing ? (
            <>
              <ClosingPanel projectId={projectId} task={shown} />
              <button type="button" className="btn task-next-to-top" data-size="sm" onClick={toTop}>
                片付けを選ぶ
              </button>
            </>
          ) : (
            view.buttons.length > 0 && <NextActionButtons projectId={projectId} detail={detail} shown={shown} buttons={view.buttons} hold={holdFrom(compact)} />
          )}
        </Notice>
      </div>
    </>
  );
}
