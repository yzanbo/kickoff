import "./PortsButton.css";
import { Network } from "lucide-react";
import { useEffect } from "react";
import { useCommandKeyProps } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { portsCommand } from "./commands";
import { portsOpenRequests, usePorts, usePortsDot } from "./portsStore";
import { PortsPopover } from "./PortsPopover";

/**
 * ステータスバーの「ポート n」（Kickoff のプロジェクトのフォルダでポートを開いているプロセスの数。0 なら出さない）。
 * チャットの実行の間に新しく現れたものがあれば点を付ける（ポップオーバーを開くと消える）。⌘K から開いたときは、0 でもポップオーバーを開いている間は出す
 */
export function PortsButton() {
  const { anchor: popoverAnchor, ...popover } = usePopover();
  const { data } = usePorts();
  const dot = usePortsDot();
  useEffect(() => portsOpenRequests.subscribe(() => popover.setOpen(true)), [popover.setOpen]);
  const count = data?.length ?? 0;
  const detached = data?.filter((p) => p.origin === "detached").length ?? 0;
  // 開くキー（ports.open）は開くだけなので、開いている間（押すと閉じる）は添えない
  const keyProps = useCommandKeyProps(popover.open ? [] : portsCommand.value, {
    tip: `プロジェクトのフォルダでポートを開いているプロセス ${count} 個${detached ? `（うち切り離されているもの ${detached} 個）` : ""}${dot ? "\nチャットの実行の間に新しく現れたものがあります" : ""}`,
  });
  if (count === 0 && !popover.open) return null;
  return (
    <>
      <button
        ref={popoverAnchor}
        type="button"
        className={cx("status-bar-button status-bar-ports", popover.open && "active")}
        aria-expanded={popover.open}
        {...keyProps}
        onClick={popover.toggle}
      >
        <Network size={13} aria-hidden /> ポート {count}
        {dot && <span className="status-bar-ports-dot" aria-label="新しく現れたものがあります" />}
      </button>
      {popover.open && <PortsPopover anchor={popoverAnchor} onClose={popover.close} />}
    </>
  );
}

/** ステータスバーを隠しているときの置き場所（⌘K から開いたら、画面の左下からポップオーバーを出す） */
export function PortsFallback() {
  const { anchor: popoverAnchor, ...popover } = usePopover<HTMLSpanElement>();
  useEffect(() => portsOpenRequests.subscribe(() => popover.setOpen(true)), [popover.setOpen]);
  if (!popover.open) return null;
  return (
    <>
      <span ref={popoverAnchor} className="ports-fallback-anchor" aria-hidden />
      <PortsPopover anchor={popoverAnchor} onClose={popover.close} />
    </>
  );
}
