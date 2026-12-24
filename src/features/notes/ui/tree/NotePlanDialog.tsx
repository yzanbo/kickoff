import "./NotePlanDialog.css";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { NotePlan } from "@shared/notes/types";
import { errorMessage } from "@shared/foundation/errors";
import { notesApi } from "@/features/notes/ui/api";
import { notesKeys } from "@/features/notes/ui/keys";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { alert } from "@/foundation/ui/kit/ask";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { writeSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { storage } from "@/features/notes/ui/storage";

/**
 * ノートのタブの「AI でフォルダを整理」: 頼み（空ならおまかせ）→ AI の整理案（名前の変更・ほかのフォルダへの移動。理由つき）を、
 * チェックの一覧で見せる（初めはすべて選ぶ）→ 選んだものだけを動かす（onApply。消す・中身を書き換える案は出ない）。動かすまでノートは変わらない。
 * 頼みの書きかけはプロジェクトごとに残し（閉じずに画面ごと外れた・開き直したときに戻す）、閉じたら（動かした・やめた・Esc）消す
 */
export function NotePlanDialog({
  projectId,
  onApply,
  onClose,
}: {
  projectId: number;
  onApply: (moves: { from: string; to: string }[]) => Promise<{ moved: number; failed: string[] }>;
  onClose: () => void;
}) {
  const draft = storage.settings.planInstruction(projectId);
  const closed = () => {
    writeSetting(draft, "");
    onClose();
  };
  const { ref: dialogRef, ...dialog } = useModalDialog({ onClose: closed, closeOnBackdrop: false });
  const [instruction, setInstruction] = useSetting(draft);
  const [plan, setPlan] = useState<NotePlan | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const instructionRef = useRef<HTMLTextAreaElement>(null);
  useFieldMemory(draft.key, instructionRef);

  // 案を作る間は頼みを書き換えられない（disabled）。無効にすると入力欄からフォーカスが外れるので、
  // 終わって頼みの欄が残る（失敗・案がない）ときは、書き直せるように戻す
  useEffect(() => {
    if (!busy) instructionRef.current?.focus();
  }, [busy]);

  const makePlan = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const request = notesApi("POST /api/projects/:projectId/notes/ai-plan", { params: { projectId }, body: { instruction: instruction.trim() || null } });
    await request.then(
      (next) => {
        setPlan(next);
        setChosen(new Set(next.moves.map((_, i) => i)));
      },
      (e: unknown) => setError(errorMessage(e)),
    );
    setBusy(false);
  };

  const apply = async () => {
    if (!plan || busy) return;
    setBusy(true);
    const result = await onApply(plan.moves.filter((_, i) => chosen.has(i)));
    setBusy(false);
    dialog.close();
    if (result.failed.length > 0) await alert(`${result.failed.length} 件は動かせませんでした`, result.failed.join("\n"));
  };

  const toggle = (i: number) => {
    const next = new Set(chosen);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setChosen(next);
  };
  // 頼みの欄の薄い文に添える、案を作るキー（なければ添えない）
  const planKey = useCommandKeys(notesKeys.planCreate);
  const moves = plan?.moves ?? [];
  const hasMoves = moves.length > 0;

  return (
    <dialog ref={dialogRef} className="dialog floating app-dialog note-plan-dialog" {...dialog.dialogProps}>
      <form
        className="app-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          void (hasMoves ? apply() : makePlan());
        }}
      >
        <h2 className="app-dialog-title">AI でフォルダを整理</h2>
        {!hasMoves ? (
          <>
            <p className="app-dialog-message">
              {plan
                ? "整理する案はありませんでした。頼みを変えて、もう一度作れます。"
                : "ノートの名前と書き出しを AI に見せて、フォルダ分けと名前の付け直しの案を作ります。案を見て、選んだものだけを動かします（消す・中身を書き換える案は出ません）。"}
            </p>
            <textarea
              ref={instructionRef}
              autoFocus
              disabled={busy}
              rows={2}
              value={instruction}
              placeholder={`頼み（空ならおまかせ。例: 日付ごとのフォルダに分けて）${planKey ? `。${planKey} で案を作る` : ""}`}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (!matchKeyOf(e, notesKeys.planCreate)) return;
                e.preventDefault();
                void makePlan();
              }}
            />
          </>
        ) : (
          <>
            <p className="app-dialog-message">
              {moves.length} 件の案があります。動かすものを選んでください。
              {(plan?.skipped ?? 0) > 0 && `（使えない案 ${plan?.skipped} 件は除きました）`}
            </p>
            <ul className="note-plan-list">
              {moves.map((m, i) => (
                <li key={m.from}>
                  <label className="note-plan-row">
                    <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} />
                    <span className="note-plan-paths">
                      <span className="note-plan-from">{m.from}</span>
                      <ArrowRight size={12} aria-hidden />
                      <span className="note-plan-to">{m.to}</span>
                    </span>
                    {m.reason && <span className="note-plan-reason muted small">{m.reason}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        <ErrorText message={error} />
        <DialogActions
          className="app-dialog-actions"
          onCancel={dialog.close}
          submit={
            hasMoves
              ? { label: `選んだ ${chosen.size} 件を動かす`, busyLabel: "動かしています…", busy, disabled: chosen.size === 0 }
              : { label: plan ? "もう一度作る" : "案を作る", busyLabel: "AI が案を作っています…", busy }
          }
        >
          {hasMoves && (
            <button type="button" className="btn" disabled={busy} onClick={() => setPlan(null)}>
              頼みを変える
            </button>
          )}
        </DialogActions>
      </form>
    </dialog>
  );
}
