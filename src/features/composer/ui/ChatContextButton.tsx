import "./ChatContextButton.css";
import { MessageSquare } from "lucide-react";
import { useMemo, useState } from "react";
import { chatSearchText } from "@shared/chat/chatLabel";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { hoverSelect, useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { relativeTime } from "@/foundation/ui/lib/time";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { ChatLabel, useChats } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";

/** 一覧に出すチャットの数（名前で絞り込めば、それより前のものも出る） */
const MAX_ROWS = 50;

/** ほかのプロジェクトのチャットだけ、タスクの番号の前に付けるそのプロジェクトの名前（「kickoff 0063」。名前で探すときもその形で当たる） */
const otherProjectOf = (chat: Chat, projectId: number | undefined, projectName: (id: number) => string): string | null =>
  chat.project_id === projectId ? null : projectName(chat.project_id);

/**
 * チャット欄の「ほかのチャットを参照」: ほかのチャットを選ぶと、そのやり取りの記録（チャット履歴）をファイルにして添え、AI に読ませる（前の話の続きや参考にする）。
 * 「添付」「取り込む」だと何が付くのか・このチャットに混ぜるのかが分かりにくいので、読ませるだけだと分かる「参照」と呼ぶ。
 * いまのチャット（exclude）は出さない。同じプロジェクトのものを先に、最近動いた順に並べ、名前で絞り込める（候補の一覧のキー pickerKeys で選ぶ）
 */
export function ChatContextButton({ projectId, exclude, onPick }: { projectId?: number; exclude?: number; onPick: (chat: Chat) => void }) {
  const { anchor: popoverAnchor, ...popover } = usePopover();
  const { open, setOpen } = popover;
  const [query, setQuery] = useState("");
  const { projectName } = useProjects();
  // アーカイブしたチャットも出す（前の話を読み込ませたいのは、片付けたチャットのことも多い）。開いたときに初めて読む
  const { chats, loaded, error } = useChats({ archived: true, enabled: open });

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chats
      .filter((r) => r.id !== exclude && (!q || chatSearchText(r, { project: otherProjectOf(r, projectId, projectName) }).toLowerCase().includes(q)))
      .sort((a, b) => Number(b.project_id === projectId) - Number(a.project_id === projectId) || b.active_at.localeCompare(a.active_at))
      .slice(0, MAX_ROWS);
  }, [chats, query, exclude, projectId, projectName]);
  const pick = (chat: Chat | undefined) => {
    if (!chat) return;
    onPick(chat);
    setOpen(false);
    setQuery("");
  };
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: pick });

  return (
    <span className="chip-wrap">
      <IconButton
        ref={popoverAnchor}
        icon={MessageSquare}
        label="ほかのチャットを参照"
        title="ほかのチャットを参照（そのやり取りを AI に読ませて、前の話の続きや参考にします）"
        aria-expanded={open}
        type="button"
        onClick={popover.toggle}
      />
      {open && (
        <Popover anchor={popoverAnchor} side="above" gap={8} title="参照するチャット" label="参照するチャット" className="chip-popover chat-context-popover" onClose={popover.close}>
          <SearchField autoFocus value={query} onChange={setQuery} onKeyDown={nav.onKeyDown} placeholder="チャット名で探す" label="参照するチャットを探す" />
          {!loaded ? (
            error ? <ErrorText message={error} /> : <p className="muted small">読み込み中…</p>
          ) : items.length === 0 ? (
            <p className="muted small">合うチャットはありません</p>
          ) : (
            <ul className="chat-context-list">
              {items.map((r, i) => (
                <li key={r.id}>
                  <button type="button" className={cx("chat-context-row", i === nav.index && "active")} {...hoverSelect(() => nav.setIndex(i))} onClick={() => pick(r)}>
                    <span className="chat-context-title">
                      <ChatLabel chat={r} project={otherProjectOf(r, projectId, projectName)} />
                    </span>
                    <span className="muted small">
                      {projectName(r.project_id)} · {relativeTime(r.active_at)}
                      {r.archived_at && " · アーカイブ済み"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover>
      )}
    </span>
  );
}
