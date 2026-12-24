import "./AskHost.css";
import { useEffect, useRef, useState } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { setAskHost, type AskRequest } from "./ask";
import { finishAsk, nextAskId, pushAsk, removeAsk } from "./askQueue";
import { Dialog } from "./Dialog";
import { DialogActions } from "./DialogActions";
import { CheckField } from "./Field";
import { dialogKeys } from "./keys";
import { PromptAssist } from "./PromptAssist";
import { SelectOptions } from "./SelectOptions";

/** 依頼をキャンセル扱いで解決する（signal の中断時） */
function cancelAskRequest(req: AskRequest): void {
  if (req.kind === "confirm") req.resolve(false, [], "");
  else if (req.kind === "choice") req.resolve(null, false, []);
  else req.resolve(null, [], "");
}

/** 1 回だけ解決して後片付けを走らせる resolve に差し替える */
function wrapAskResolve(req: AskRequest, once: (run: () => void) => void): AskRequest {
  if (req.kind === "confirm") return { ...req, resolve: (ok: boolean, checked: boolean[], selected: string) => once(() => req.resolve(ok, checked, selected)) };
  if (req.kind === "choice") return { ...req, resolve: (value: string | null, remember: boolean, checked: boolean[]) => once(() => req.resolve(value, remember, checked)) };
  return { ...req, resolve: (value: string | null, checked: boolean[], selected: string) => once(() => req.resolve(value, checked, selected)) };
}

/** App に 1 つだけ置く（ダイアログを表示する場所）。開いている間に来た依頼は順番に待たせ、閉じたら次を出す */
export function AskHost() {
  const [queue, setQueue] = useState<readonly { id: number; req: AskRequest }[]>([]);
  useEffect(() => {
    const cleanups = new Map<number, () => void>();
    setAskHost((raw) => {
      if (raw.signal?.aborted) {
        cancelAskRequest(raw);
        return;
      }
      const id = nextAskId();
      let settled = false;
      let item: { id: number; req: AskRequest };
      const detach = () => {
        raw.signal?.removeEventListener("abort", onAbort);
        cleanups.delete(id);
      };
      const onAbort = () => {
        detach();
        setQueue((q) => removeAsk(q, item));
        if (settled) return;
        settled = true;
        cancelAskRequest(raw);
      };
      const req = wrapAskResolve(raw, (run) => {
        if (settled) return;
        settled = true;
        detach();
        run();
      });
      item = { id, req };
      if (raw.signal) {
        raw.signal.addEventListener("abort", onAbort, { once: true });
        cleanups.set(id, detach);
      }
      setQueue((q) => pushAsk(q, item));
    });
    return () => {
      for (const cleanup of [...cleanups.values()]) cleanup();
      setAskHost(undefined);
    };
  }, []);
  const head = queue[0];
  // 依頼ごとに作り直し、入力・チェックの状態を初めの値から始める
  return head ? <RequestDialog key={head.id} req={head.req} onDone={() => setQueue((q) => finishAsk(q, head))} /> : null;
}

/** 1 つの依頼のダイアログ */
function RequestDialog({ req, onDone }: { req: AskRequest; onDone: () => void }) {
  const [value, setValue] = useState(req.kind === "prompt" ? (req.initial ?? "") : "");
  // 案を作ってもらう欄（assist）に書いた文
  const [wish, setWish] = useState("");
  // 「次からはこれにする」（初めは外す）・添えるチェック（checks の順）・入力に添える一覧で選んでいるもの
  const [remember, setRemember] = useState(false);
  const [checked, setChecked] = useState<boolean[]>(() => (req.checks ?? []).map((c) => Boolean(c.initial)));
  const [selected, setSelected] = useState(req.kind === "choice" ? "" : (req.select?.initial ?? ""));
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const assistRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // 入力ならその欄に、確認ならキャンセルにピントを置く（Enter で誤って実行しない）
    if (req.kind === "prompt" && req.assist) {
      assistRef.current?.focus();
    } else if (req.kind === "prompt" && req.multiline) {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    } else if (req.kind === "prompt") {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (req.kind === "confirm" && req.hideCancel) {
      ref.current?.querySelector<HTMLButtonElement>(".app-dialog-actions .btn-primary")?.focus();
    } else {
      cancelRef.current?.focus();
    }
  }, [req]);

  // 入力した文字に合わせた一覧の様子（決められない入力なら、ボタンも Enter も効かせない）
  const selectState = req.kind === "prompt" ? req.select?.stateFor?.(value.trim()) : undefined;
  const cannotSubmit = req.kind === "prompt" && ((!value.trim() && !req.optional) || selectState?.blocked === true);

  const done = useRef(false);
  const finish = (ok: boolean, choice?: string) => {
    // 決めたあとの close（Esc・背景と同じ知らせ）では、もう答えない
    if (done.current || (ok && cannotSubmit)) return;
    done.current = true;
    if (req.kind === "confirm") req.resolve(ok, checked, selected);
    else if (req.kind === "choice") req.resolve(ok ? (choice ?? null) : null, remember, checked);
    else req.resolve(ok ? value.trim() : null, checked, selected);
    ref.current?.close();
    onDone();
  };

  const select = req.kind === "choice" ? undefined : req.select;
  const confirmLabel = req.kind === "choice" ? "" : (select?.confirmLabelOf?.(selected) ?? req.confirmLabel ?? (req.kind === "prompt" ? "保存" : "OK"));
  const danger = req.kind === "confirm" && req.danger;
  // 文を書いたら、外側を押した・画面を替えた（revealPage）だけでは閉じない（書いた文が消えるため。Esc とキャンセルでは閉じる）
  const written = req.kind === "prompt" && (value !== (req.initial ?? "") || wish !== "");
  // 1 行の入力欄（左に添える文があれば、その右に並べる）
  const lineInput = req.kind === "prompt" && (
    <input ref={inputRef} type="text" value={value} placeholder={req.placeholder} maxLength={req.maxLength ?? 200} onChange={(e) => setValue(e.target.value)} />
  );

  const actions = (
    <DialogActions className="app-dialog-actions" cancelRef={cancelRef} onCancel={req.kind === "confirm" && req.hideCancel ? undefined : () => finish(false)}>
      {req.kind === "choice" ? (
        req.choices.map((c) => (
          <button key={c.value} type="button" className={`btn ${c.primary ? "btn-primary" : c.danger ? "btn-danger" : ""}`} disabled={c.disabled} onClick={() => finish(true, c.value)}>
            {c.label}
          </button>
        ))
      ) : (
        <button
          type={req.kind === "prompt" ? "submit" : "button"}
          className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
          disabled={cannotSubmit}
          onClick={req.kind === "confirm" ? () => finish(true) : undefined}
        >
          {confirmLabel}
        </button>
      )}
    </DialogActions>
  );

  return (
    <Dialog
      dialogRef={ref}
      title={req.title}
      // 選択肢（ボタンが 3 つ以上並ぶ）と、案を作ってもらう欄のある入力（案が並ぶ）は広げる
      size={req.kind === "choice" || (req.kind === "prompt" && req.assist) ? 520 : undefined}
      closeOnBackdrop={!written}
      onClose={() => finish(false)}
      onSubmit={() => finish(true)}
      actions={actions}
    >
      {req.message && <p className="app-dialog-message">{req.message}</p>}
      {req.kind === "prompt" && req.assist && <PromptAssist assist={req.assist} text={wish} onText={setWish} value={value} onPick={setValue} textRef={assistRef} />}
      {req.kind === "prompt" && (
        <label className="field">
          {req.label && <span className="field-label">{req.label}</span>}
          {req.multiline ? (
            <textarea
              ref={textareaRef}
              className="app-dialog-textarea"
              value={value}
              placeholder={req.placeholder}
              rows={3}
              maxLength={4000}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                // 決めるキー（Enter）で決める（Shift+Enter は改行。変換を確定する Enter は matchKeyOf が合わせない）
                if (!matchKeyOf(e, dialogKeys.confirm)) return;
                e.preventDefault();
                finish(true);
              }}
            />
          ) : req.prefix ? (
            <span className="app-dialog-prefixed">
              <span className="app-dialog-prefix">{req.prefix}</span>
              {lineInput}
            </span>
          ) : (
            lineInput
          )}
        </label>
      )}
      {select && (
        <label className="field">
          <span className="field-label">{select.label}</span>
          <select value={selected} disabled={selectState?.disabled} onChange={(e) => setSelected(e.target.value)}>
            <SelectOptions options={select.options} />
          </select>
          {selectState?.note && <span className="field-help">{selectState.note}</span>}
        </label>
      )}
      {req.kind === "choice" && req.remember && <CheckField className="app-dialog-remember" label={req.remember} checked={remember} onChange={setRemember} />}
      {req.checks?.map((check, i) => (
        <CheckField
          key={check.label}
          className="app-dialog-remember"
          label={check.label}
          help={check.help?.(checked[i] ?? false)}
          checked={checked[i] ?? false}
          onChange={(on) => setChecked((prev) => prev.map((v, j) => (j === i ? on : v)))}
        />
      ))}
    </Dialog>
  );
}
