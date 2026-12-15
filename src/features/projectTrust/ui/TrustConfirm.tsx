import "./TrustConfirm.css";
import { Plug, ShieldOff, ShieldQuestion } from "lucide-react";
import { actionLabel, confirmActions, confirmText, trustRequestOf, type TrustAction } from "@shared/projectTrust/confirm";
import { noFound, type TrustConfirm as Confirm } from "@shared/projectTrust/found";
import type { FoundConfig } from "@shared/projectTrust/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Notice } from "@/foundation/ui/kit/Notice";
import { FoundDetails } from "./FoundDetails";
import { sendTrust } from "./trustStores";

const ICONS = { ask: ShieldQuestion, untrusted: ShieldOff, new_mcps: Plug, skipped_mcps: Plug } as const;

/** 「見つけたものを見る」の中身（信頼するかを聞くときは作業場所の全部、MCP を聞くときは並べた MCP だけ） */
const detailsOf = (trustConfirm: Confirm, found: FoundConfig): FoundConfig => (trustConfirm.kind === "new_mcps" || trustConfirm.kind === "skipped_mcps" ? { ...noFound(), mcps: trustConfirm.mcps } : found);

/**
 * 入力欄の上の信頼の確かめ（信頼する／しない・信頼していない・増えた MCP を使う／使わない・使わないにした MCP）。
 * 答えるまで送れないものは、置く側が入力欄の送れない理由（ComposerSend.blocked）にも渡す（useTrustGate）
 */
export function TrustConfirm({
  projectId,
  worktree = null,
  trustConfirm,
  found,
  providerLabel,
}: {
  projectId: number;
  worktree?: string | null;
  trustConfirm: Confirm;
  found: FoundConfig;
  providerLabel: string;
}) {
  const action = useAction<TrustAction>();
  const press = (a: TrustAction) => void action.run(a, () => sendTrust(projectId, trustRequestOf(a, trustConfirm, found)));
  const text = confirmText(trustConfirm, found, providerLabel);
  const Icon = ICONS[trustConfirm.kind];
  return (
    <Notice look="boxed" className="trust-confirm" data-kind={trustConfirm.kind} role="status">
      <Icon size={14} className="trust-confirm-icon" aria-hidden />
      <div className="trust-confirm-body">
        <span className="trust-confirm-title">{text.title}</span>
        {text.mcps && <span className="trust-confirm-mcps">{text.mcps}</span>}
        {text.note && <span className="trust-confirm-note">{text.note}</span>}
        <FoundDetails found={detailsOf(trustConfirm, found)} projectId={projectId} worktree={worktree} />
        <ErrorText message={action.error} />
      </div>
      <span className="trust-confirm-actions">
        {confirmActions(trustConfirm).map((a, i) => (
          <button key={a} type="button" className={cx("btn", i === 0 && "btn-primary")} data-size="sm" disabled={action.busy !== null} onClick={() => press(a)}>
            {actionLabel(a, trustConfirm)}
          </button>
        ))}
      </span>
    </Notice>
  );
}
