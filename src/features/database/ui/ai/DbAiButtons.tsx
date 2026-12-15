import { Sparkles, SquareTerminal } from "lucide-react";
import { dbAskPrompt } from "./dbAsk";
import { chatLabelText } from "@shared/chat/chatLabel";
import { isAiVisible } from "@shared/database/aiVisibility";
import { previewRowsSql } from "@shared/database/dbFilter";
import { qualifiedTable } from "@shared/database/dialect";
import { DB_TABLE_PAGE_ROWS, type DbConnection, type DbObjectPath, type DbRowFilter, type DbSort } from "@shared/database/types";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { useChats, useKnownChat, useMainChat, useViewingChat } from "@/features/chat/ui";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { askDbInChat, startDbChat } from "./dbChat";
import { objectPathLabel } from "@/features/database/ui/dbFormat";

/** AI に見せない接続のときのボタンの説明 */
export const AI_HIDDEN_TIP = "この接続は AI に見せない設定です（接続の編集の「チャットの AI に見せる」で変えられます）";

/** テーブルのタブの「SQL で開く」: いまの絞り込み・並べ替えのまま、データを読む SQL（場所つきの名前）を新しい SQL のタブに書いて開く */
export function OpenAsSqlButton({ connection, tab, filter, sort }: { connection: DbConnection; tab: DbTableTab; filter: DbRowFilter; sort: DbSort[] }) {
  const client = useDbClient();
  const open = () => {
    const sql = previewRowsSql(tab.name, filter, sort, connection.engine, DB_TABLE_PAGE_ROWS, qualifiedTable(connection.engine, tab.path, tab.name));
    client.openSql(connection, `${sql};`);
  };
  return (
    <button type="button" className="btn" data-size="sm" onClick={open} data-tip="いまの絞り込み・並べ替えのまま、データを読む SQL を新しい SQL のタブで開く">
      <SquareTerminal size={13} aria-hidden /> SQL で開く
    </button>
  );
}

/** 「AI に聞く」で選べるいまあるチャットの数（最近動いた順） */
const ASK_CHAT_CHOICES = 15;

/**
 * テーブルの「AI に聞く」（テーブルのタブ・ER 図の選んだテーブル）: 聞きたいことと聞く先（新しいチャット・このチャット・最近動いたチャット）を選んでもらい、
 * そのまま送る（書き終えた時点で送るつもりがあるので、入力欄では止めない。いまあるチャットが作業中なら送信待ちに入れる）。中身は AI が kickoff_db のツールで読む
 */
export function AskAiButton({ connection, path, tables, label = "AI に聞く" }: { connection: DbConnection; path: DbObjectPath; tables: string[]; label?: string }) {
  const client = useDbClient();
  const hidden = !isAiVisible(connection);
  const mainChatId = useMainChat();
  const viewingChatId = useViewingChat();
  const viewing = viewingChatId !== null && mainChatId === viewingChatId;
  const mainChat = useKnownChat(mainChatId ?? 0);
  const { chats } = useChats({ projectId: client.projectId });
  const ask = async () => {
    const place = objectPathLabel(path) || "既定の場所";
    const targets = [...(mainChat && mainChat.archived_at === null ? [mainChat] : []), ...chats.filter((c) => c.id !== mainChat?.id && c.archived_at === null).slice(0, ASK_CHAT_CHOICES)];
    const answer = await prompt({
      title: tables.length === 1 ? `「${tables[0]}」について AI に聞く` : `選んだ ${tables.length} 個のテーブルについて AI に聞く`,
      message: `AI はこの接続（${connection.name}）の構造と中身を、DB のツールで読んでから答えます${connection.ai_access === "ask" ? "（SQL を流す前に承認を聞きます）" : ""}。決めたらすぐ送ります（作業中のチャットなら送信待ちに入れます）。`,
      label: "聞きたいこと",
      placeholder: "例: 先月いちばん多く注文した人は？",
      confirmLabel: "チャットで聞く",
      select: {
        label: "聞く先",
        initial: "new",
        options: [
          { value: "new", label: "新しいチャット" },
          ...targets.map((c) => ({ value: String(c.id), label: c.id === mainChat?.id ? `${viewing ? "いま見ているチャット" : "このチャット"}（${chatLabelText(c, "ui")}）` : chatLabelText(c, "ui") })),
        ],
      },
    });
    if (!answer?.value.trim()) return;
    const text = dbAskPrompt(connection, place, tables, answer.value);
    const chat = targets.find((c) => String(c.id) === answer.selected);
    const fail = reportFailure(chat ? "チャットに送れませんでした" : "チャットを作れませんでした");
    if (chat) return askDbInChat(chat, text).catch(fail);
    await startDbChat(client.projectId, text, `DB「${tables.length > 3 ? `${tables.slice(0, 3).join("・")} ほか ${tables.length - 3} 個` : tables.join("・")}」について`).catch(fail);
  };
  return (
    <button type="button" className="btn" data-size="sm" disabled={hidden || tables.length === 0} onClick={() => void ask()} data-tip={hidden ? AI_HIDDEN_TIP : "聞きたいことを書いて、新しいチャットか選んだチャットで AI に聞く（すぐ送る）"}>
      <Sparkles size={13} aria-hidden /> {label}
    </button>
  );
}
