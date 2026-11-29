import "./GitHubThreadActions.css";
import { useState } from "react";
import type { GitHubReviewThread } from "@shared/github/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useGitHubDetailContext } from "./githubDetailContext";
import { GitHubMarkdownField } from "./GitHubMarkdownField";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";

/**
 * スレッドの下の「返信」（押すと書く欄を開く）と「解決済みにする / 解決を戻す」（どちらもそのアカウントにできるときだけ）。PR の中身の外（渡されていない所）では出さない。
 * 返信の書きかけはスレッドごとに残し、書きかけがあれば書く欄を開いたまま戻す（送った・「やめる」で消す）
 */
export function GitHubThreadActions({ thread }: { thread: GitHubReviewThread }) {
  const { threadActions: actions, place } = useGitHubDetailContext();
  const draftKey = `${place.projectId ?? "none"}:thread:${thread.id}`;
  const [text, setText] = useSetting(storage.settings.commentDraft(draftKey));
  const [writingNow, setWriting] = useState(false);
  const writing = writingNow || text !== "";
  /** やめる: 書きかけを消して閉じる */
  const cancel = () => {
    setText("");
    setWriting(false);
  };
  const action = useAction<"reply" | "resolve">();
  if (!actions || (!thread.can_reply && !thread.can_resolve)) return null;
  const busy = action.busy !== null;
  const send = () =>
    text.trim() &&
    !busy &&
    void action.run("reply", async () => {
      await actions.reply(thread, text);
      setText("");
      setWriting(false);
    });
  return (
    <div className="github-thread-actions">
      {writing && (
        <GitHubMarkdownField value={text} onChange={setText} memoryKey={draftKey} label="返信" placeholder="返信を書く（Markdown。⌘Enter で送る）" onSubmit={send} disabled={busy} autoFocus minRows={2} />
      )}
      <ErrorText message={action.error} />
      <div className="github-thread-buttons">
        {!thread.can_reply ? null : writing ? (
          <>
            <button type="button" className="btn" data-size="sm" disabled={busy} onClick={cancel}>
              やめる
            </button>
            <button type="button" className="btn btn-primary" data-size="sm" disabled={!text.trim() || busy} onClick={send}>
              {action.busy === "reply" ? "送っています…" : "返信する"}
            </button>
          </>
        ) : (
          <button type="button" className="btn" data-size="sm" onClick={() => setWriting(true)}>
            返信
          </button>
        )}
        {thread.can_resolve && (
          <button type="button" className="btn" data-size="sm" disabled={busy} onClick={() => void action.run("resolve", () => actions.resolve(thread, !thread.resolved))}>
            {action.busy === "resolve" ? "変えています…" : thread.resolved ? "解決を戻す" : "解決済みにする"}
          </button>
        )}
      </div>
    </div>
  );
}
