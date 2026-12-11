import "./RestartResumeConfirm.css";
import { History } from "lucide-react";
import type { RestartResumeAction, RestartResumeState } from "@shared/chat/chatLive";
import { queueApi } from "@/features/queue/ui/api";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { cx } from "@/foundation/ui/lib/cx";
import { restartResumesStore } from "./restartResumes";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { defaultResumeChoice, resumeActionsFor, resumeChoiceLabel, resumeChoiceTip } from "./restartResumeChoices";
import { Notice } from "@/foundation/ui/kit/Notice";

/**
 * 起動したときの再開の確かめを待っている間に出す行と、その場で決めるボタン。送信待ちがあれば送信待ちの上（決めるまで送らない。
 * 会話を見ながら、送信待ちを直す・消す・並べ替えてから決められる）、なければ入力欄の上（standalone。作業の途中で止まったことと、続けるか）
 */
export function RestartResumeConfirm({ chatId, resume, standalone = false }: { chatId: number; resume: RestartResumeState; standalone?: boolean }) {
  const action = useAction<RestartResumeAction>();
  const answer = (a: RestartResumeAction) =>
    void action.run(a, async () => restartResumesStore.set(await queueApi("POST /api/restart-resumes", { body: { decisions: [{ chat_id: chatId, action: a }] } })));
  const primary = defaultResumeChoice(resume);
  return (
    <Notice look={standalone ? "boxed" : "full"} className={cx("restart-resume-confirm", standalone && "standalone")} role="status">
      <History size={14} className="restart-resume-confirm-icon" aria-hidden />
      <span className="restart-resume-confirm-text">
        {resume.queued ? (
          <>
            前回の終了で残った送信待ちです。決めるまで送りません。
            {resume.interrupted && <span className="restart-resume-confirm-note">アプリの終了で、作業の途中で止まりました。</span>}
          </>
        ) : (
          "前回の終了で、作業の途中で止まりました。"
        )}
      </span>
      <span className="restart-resume-confirm-actions">
        {resumeActionsFor(resume).map((a) => (
          <button
            key={a}
            type="button"
            className={cx("btn", a === primary && "btn-primary")}
            data-size="sm"
            disabled={action.busy !== null}
            title={resumeChoiceTip(a, resume.queued)}
            onClick={() => answer(a)}
          >
            {resumeChoiceLabel(a, resume.queued)}
          </button>
        ))}
      </span>
      <ErrorText message={action.error} />
    </Notice>
  );
}
