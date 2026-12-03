import "./AllDockerOutsideRow.css";
import { Ellipsis, RotateCcw, ScrollText } from "lucide-react";
import type { DockerOutsideActionBody, DockerOutsideContainer } from "@shared/docker/types";
import { DOCKER_OUTSIDE_BUSY_LABELS } from "@shared/docker/types";
import { cx } from "@/foundation/ui/lib/cx";
import { confirm } from "@/foundation/ui/kit/ask";
import { CloseButton, IconButton } from "@/foundation/ui/kit/IconButton";
import { PathParts } from "@/foundation/ui/kit/PathParts";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { DockerActionItems } from "@/features/docker/ui/DockerActionItems";
import { outsideActions, specOf, type OutsideActionId } from "@/features/docker/ui/dockerActions";
import { DockerMarkGlyph } from "@/features/docker/ui/DockerMarkGlyph";
import { OUTSIDE_TAG, outsideFailureTitle, outsideMark, outsideOrigin, outsidePorts, outsideRemoveMessage, outsideStatusText } from "./allDockerModel";

/** 「Kickoff の外」の札（欄の見出しと、外のコンテナの行ごと。欄を畳んでも行だけで分かるように） */
export const OutsideTag = () => (
  <Tag look="outline" className="all-docker-outside-tag small" data-tip="Kickoff のどのプロジェクトの作業場所（本体・ワークツリー）の compose にも入らないコンテナ">
    {OUTSIDE_TAG}
  </Tag>
);

/**
 * Kickoff の外のコンテナ 1 行（印・名前・「Kickoff の外」の札・様子・ポート・作った所・操作）。操作はいつもボタンで出し、同じものを右クリックと「⋯」にも入れる。
 * 片付けは毎回確かめる（どのプロジェクトにも入らないこと・名前付きのボリュームを消さないことを書く）。最後の失敗は行の下に残し［×］で閉じる
 */
export function AllDockerOutsideRow({ container: c, logsOpen, act, onLogs }: { container: DockerOutsideContainer; logsOpen: boolean; act: (body: DockerOutsideActionBody) => Promise<void>; onLogs: () => void }) {
  const menu = useContextMenu();
  const specs = outsideActions(c);
  const spec = (id: OutsideActionId) => specOf(specs, id);
  const send = (action: DockerOutsideActionBody["action"]) => void act({ action, container: c.id });
  const perform = async (id: OutsideActionId) => {
    if (id === "logs") return onLogs();
    if (id === "remove") {
      const ok = await confirm({ title: "コンテナを片付けますか？", message: outsideRemoveMessage(c), confirmLabel: "片付ける", danger: true });
      if (ok === null) return;
    }
    send(id);
  };
  const origin = outsideOrigin(c);
  const mark = outsideMark(c);
  const live = c.state === "running" || c.state === "paused" || c.state === "restarting";
  // 行の主な操作（動いていれば停止、ほかは起動。押せる条件と理由は操作の表）
  const primary: OutsideActionId = live ? "stop" : "start";

  return (
    <div className={cx("all-docker-outside", logsOpen && "is-logs-open")}>
      <div className="all-docker-outside-row" onContextMenu={(e) => menu.open(e)}>
        <DockerMarkGlyph mark={mark} />
        <span className="all-docker-outside-name" data-tip={c.image}>
          {c.name}
        </span>
        <OutsideTag />
        <span className={cx("all-docker-outside-status small", mark === "failed" ? "is-failed" : "muted")}>{outsideStatusText(c)}</span>
        <span className="all-docker-outside-ports small">
          {outsidePorts(c).map((p) => (
            <span key={p}>:{p}</span>
          ))}
        </span>
        <span className="all-docker-outside-actions">
          {c.operation ? (
            <span className="all-docker-outside-busy small">{DOCKER_OUTSIDE_BUSY_LABELS[c.operation.action]}</span>
          ) : (
            <button type="button" className="btn" data-size="sm" disabled={spec(primary)?.disabled} title={spec(primary)?.title} onClick={() => void perform(primary)}>
              {spec(primary)?.label}
            </button>
          )}
          {c.state === "running" && <IconButton icon={RotateCcw} label="再起動" disabled={spec("restart")?.disabled} onClick={() => void perform("restart")} />}
          <IconButton icon={ScrollText} label="ログ（右に出す）" active={logsOpen} onClick={() => void perform("logs")} />
          <IconButton icon={Ellipsis} label="コンテナの操作" className="all-docker-outside-more" onClick={(e) => menu.toggle(e)} />
        </span>
        <span className="all-docker-outside-origin small muted" data-tip={origin.kind === "dir" ? `compose で作ったフォルダ: ${origin.path}` : undefined}>
          {origin.kind === "dir" ? <PathParts path={origin.path} nameClass="all-docker-outside-origin-name" dirClass="all-docker-outside-origin-dir" /> : origin.text}
        </span>
      </div>
      {c.failure && (
        <div className="all-docker-outside-failure small" role="alert">
          <div className="all-docker-outside-failure-head">
            <span>{outsideFailureTitle(c.failure.action)}</span>
            <CloseButton label="閉じる" iconSize={13} onClick={() => send("dismiss")} />
          </div>
          <pre className="all-docker-outside-stderr">{c.failure.message}</pre>
          <code className="all-docker-outside-command muted">{c.failure.command}</code>
        </div>
      )}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label={`${c.name} の操作`} ignore=".all-docker-outside-more" onClose={menu.close}>
          <DockerActionItems specs={specs} run={(id) => void perform(id)} />
        </PopupMenu>
      )}
    </div>
  );
}
