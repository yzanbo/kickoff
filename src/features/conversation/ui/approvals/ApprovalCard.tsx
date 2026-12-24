import "./ApprovalCard.css";
import { Suspense, useState } from "react";
import type { Approval } from "@shared/chat/approvalTypes";
import { REMEMBER_SCOPE_LABELS } from "@shared/ai/approvals";
import { toolText } from "@/features/chat/ui";
import { QuestionCard } from "./QuestionCard";
import { ApprovalDenyForm } from "./ApprovalDenyForm";
import { useResolve } from "./useResolveApproval";
import { approvalFieldDraft, useApprovalDraft, writeApprovalDraft } from "./approvalDraftStore";
import { patchDenyDraft } from "@/features/conversation/ui/storedApprovalDrafts";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useOptionalSubagentNav } from "@/features/chat/ui";
import { toolRowViewOf } from "@/features/conversation/ui/tools/toolRowViews";
import { workflowRuns } from "@/features/conversation/ui/workflows/selectors";
import { useSubagentsView, agentHueStyle } from "@/features/subagents/ui";

/** ツール実行の承認依頼、AI からの質問（AskUserQuestion）、または通信の切断で何度再開しても続かなかったときの再開の確認 */
export function ApprovalCard({ approval }: { approval: Approval }) {
  if (approval.kind === "reconnect" || approval.kind === "usage_limit") return <ReconnectCard approval={approval} />;
  return (
    <>
      <ApprovalFrom approval={approval} />
      {approval.kind === "question" ? <QuestionCard approval={approval} /> : <PermissionCard approval={approval} />}
    </>
  );
}

/**
 * サブエージェントからの依頼なら、カードの上に「サブエージェント「調査」からの依頼」と添え、「開く」でそのサブエージェントを開く
 * （設定の開き方。ワークフローの中のサブエージェントなら、ワークフローの名前も添える。どのサブエージェントが待っているかはサブエージェントのセレクターの askers。メインエージェントの依頼・チャットの画面の外では出さない）
 */
function ApprovalFrom({ approval }: { approval: Approval }) {
  const view = useSubagentsView();
  const subagents = useOptionalSubagentNav();
  if (!view) return null;
  const key = view.askers.get(approval.id);
  const entry = key === undefined ? undefined : view.tree.byKey.get(key);
  if (!entry) return approval.agent_id ? <WorkflowApprovalFrom chatId={approval.chat_id} agentId={approval.agent_id} /> : null;
  return (
    <div className="approval-from small" style={agentHueStyle(view.hues.get(entry.key))}>
      <span className="agent-dot" aria-hidden />
      サブエージェント「{entry.description}」からの依頼
      {subagents && (
        <button type="button" className="link-button" title="このサブエージェントを開く（設定の開き方で、流れの中のカードか右の欄）" onClick={() => subagents.open(entry.key)}>
          開く
        </button>
      )}
    </div>
  );
}

/** ワークフローの中のサブエージェントからの依頼（サブエージェントの一覧にはないので、ワークフローの記録から名前を探す） */
function WorkflowApprovalFrom({ chatId, agentId }: { chatId: number; agentId: string }) {
  const runs = workflowRuns.useFor(chatId);
  const run = runs.findLast((r) => r.agents.some((a) => a.agent_id === agentId));
  if (!run) return null;
  return (
    <div className="approval-from small">
      ワークフロー「{run.name}」のサブエージェント「{run.agents.find((a) => a.agent_id === agentId)?.label}」からの依頼
    </div>
  );
}

/** 止まった作業を再開するかの確認（通信の切断で自動の再開が続かなかった・使用枠が戻った）: 再開する（もう一度「続けて」を送る）か、やめる（失敗のまま）か */
function ReconnectCard({ approval }: { approval: Approval }) {
  const { sending, error, resolve } = useResolve(approval);
  const usage = approval.kind === "usage_limit";
  return (
    <div className="approval-card card">
      <div className="approval-head">
        <span className="approval-badge tag reconnect-badge" data-look="solid">{usage ? "使用枠" : "再開の確認"}</span>
        <span className="approval-title">{approval.title}</span>
      </div>
      {approval.description && <p className="muted small">{approval.description}</p>}
      <div className="approval-actions">
        <button className="btn btn-primary" disabled={sending} onClick={() => void resolve({ action: "allow" })}>
          再開する
        </button>
        <button className="btn" disabled={sending} onClick={() => void resolve({ action: "deny" })} title={
            usage
              ? "再開せずに止めたままにする（送信待ちも止めたまま。あとでメッセージを送ると、続きから再開します）"
              : "再開せずに止めたままにする（あとでメッセージを送ると、続きから再開します）"
          }>
          やめる
        </button>
      </div>
      <ErrorText message={error} />
    </div>
  );
}

function PermissionCard({ approval }: { approval: Approval }) {
  const { sending, error, resolve } = useResolve(approval);
  // 拒否の欄を開いていたかは書きかけと一緒に残す（カードが外れて戻っても、書いていた理由の欄のまま）
  const draft = useApprovalDraft(approval.chat_id, approval.id);
  const denying = draft?.kind === "deny" && draft.denying;
  const setDenying = (open: boolean) => writeApprovalDraft(approval.chat_id, approval.id, (prev) => patchDenyDraft(prev, { denying: open }));
  // このカードで「拒否…」を押して開いたか（開いた欄にだけピントを置く。開いたまま残していた欄を、戻ったときに勝手に選ばない）
  const [openedHere, setOpenedHere] = useState(false);
  const description = typeof approval.input.description === "string" ? approval.input.description : approval.description;
  const view = toolRowViewOf(approval.tool_name, approval.input);

  return (
    <div className="approval-card card">
      <div className="approval-head">
        <span className="approval-badge tag" data-look="solid">承認待ち</span>
        <span className="approval-title">{approval.title ?? toolText().toolLabel(approval.tool_name)}</span>
      </div>
      {description && <p className="muted small">{description}</p>}
      <pre className="approval-command">
        {/* 中身はツールの見せ方の表から（コマンドはシェルの文法の色・AI が DB に流す SQL は全文を SQL の色で） */}
        <Suspense fallback={toolText().describeApprovalInput(approval.tool_name, approval.input)}>
          {view?.ApprovalBody ? <view.ApprovalBody input={approval.input} name={approval.tool_name} /> : toolText().describeApprovalInput(approval.tool_name, approval.input)}
        </Suspense>
      </pre>
      {denying ? (
        // 「戻る」・Esc は選び直すための操作なので、書いた理由と添付は残す（もう一度「拒否…」を押すと戻る。答えたら片付く）
        <ApprovalDenyForm draft={approvalFieldDraft(approval.chat_id, approval.id, "deny")} focusOnOpen={openedHere} sending={sending} onBack={() => setDenying(false)} onDeny={(reason) => void resolve({ action: "deny", ...reason })} />
      ) : (
        <div className="approval-actions">
          <button className="btn btn-primary" disabled={sending} onClick={() => void resolve({ action: "allow" })}>
            許可
          </button>
          {approval.can_remember && (
            <button className="btn" disabled={sending} onClick={() => void resolve({ action: "allow_always" })} title={REMEMBER_SCOPE_LABELS[approval.remember_scope ?? "rule"].title}>
              {REMEMBER_SCOPE_LABELS[approval.remember_scope ?? "rule"].label}
            </button>
          )}
          <button className="btn" disabled={sending} title="拒否する（理由・画像を添えるか、理由なしで拒否するかを選べます）" onClick={() => (setOpenedHere(true), setDenying(true))}>
            拒否…
          </button>
        </div>
      )}
      <ErrorText message={error} />
    </div>
  );
}
