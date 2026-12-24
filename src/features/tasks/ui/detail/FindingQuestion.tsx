import { useState } from "react";
import { answerHeadOf, answerTextOf, skipOptionText } from "@shared/tasks/findings";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { Tag } from "@/foundation/ui/kit/Tag";
import { answerFinding, type FindingTarget } from "./findingActions";
import { useDraftHold } from "./sections/draftHold";

/**
 * 指摘の問いと答え: AI の問い・選択肢（おすすめの印。最後にいつも「直さない」）・「そのほか」の欄と、答えたあとの答え（どこで答えたか）。
 * 選択肢は縦に並べ、おすすめの印は右端に出す。答える欄は、未対応の「人の判断が要る」指摘にだけ出す（答え直してもよい）。問いのない「人の判断が要る」指摘は、直す前に AI がチャットで聞く
 */
export function FindingQuestion({ t }: { t: FindingTarget }) {
  const f = t.finding;
  const [other, setOther] = useState("");
  useDraftHold(other.trim() !== "");
  const answering = f.status === "open" && f.needs_human;
  if (!answering && f.answer === null) return null;
  const chosen = f.answer?.kind === "option" ? f.answer.option : null;
  const sendOther = () => {
    const text = other.trim();
    if (!text) return;
    // 先に空にする（書きかけがあると、答えた行が閉じない）。保存できなければ、書いた文を戻す（その間に書き足していれば、そちらを残す）
    setOther("");
    void answerFinding(t, { kind: "other", text }).then((ok) => {
      if (!ok) setOther((now) => now || text);
    });
  };
  return (
    <div className="task-finding-question" data-answering={answering || undefined}>
      {f.question !== null ? (
        <p className="task-finding-body">問い: {f.question}</p>
      ) : (
        answering && <p className="task-finding-meta muted">AI の問いはまだありません（直す前に AI がチャットで聞きます。ここで答えてもかまいません）。</p>
      )}
      {f.answer && (
        <p className="task-finding-meta">
          {answerHeadOf(f.answer)}: {answerTextOf(f, f.answer)}
        </p>
      )}
      {answering && (
        <>
          <div className="task-finding-options" role="group" aria-label={`「${f.title}」の選択肢`}>
            {(f.options ?? []).map((option, index) => (
              <button
                // 選択肢は AI が書いたあと並びを変えないので、番号で見分ける
                key={index}
                type="button"
                className="btn task-finding-option"
                data-size="xs"
                data-look={chosen === index ? "outline" : undefined}
                aria-pressed={chosen === index}
                onClick={() => void answerFinding(t, { kind: "option", option: index })}
              >
                <span>{option.text}</span>
                {option.recommended && <Tag className="task-finding-recommended">おすすめ</Tag>}
              </button>
            ))}
            <button type="button" className="btn task-finding-option" data-size="xs" onClick={() => void answerFinding(t, { kind: "skip" })}>
              <span>{skipOptionText(f.skip_reason)}</span>
            </button>
          </div>
          <form
            className="task-finding-other"
            onSubmit={(e) => {
              e.preventDefault();
              sendOther();
            }}
          >
            <input
              type="text"
              value={other}
              maxLength={TASK_TEXT_MAX}
              placeholder="そのほか（直さないときは「直さない」を選ぶ）"
              aria-label={`「${f.title}」にそのほかの答えを書く`}
              onChange={(e) => setOther(e.target.value)}
            />
            <button type="submit" className="btn" data-size="xs" disabled={!other.trim()}>
              答える
            </button>
          </form>
        </>
      )}
    </div>
  );
}
