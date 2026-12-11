// チャットの入力欄: 作業していなければ送る。作業中なら「伝える」（止めずにいまの作業に伝える）か「送信待ちへ」（終わってから送る）、それと止める。
// 書きかけは本体ごと・チャットごとに端末に残す（画面を離れても・アプリを開き直しても戻す。送ったら消す）。送れない理由（プロジェクトの信頼の確かめ）があれば、書けるが送らない
import { useState } from "react";
import { withChatText } from "../lib/drafts";
import { useHostDrafts } from "../state/drafts";
import { Text, TextInput, View } from "react-native";
import { Button } from "../ui/Button";
import { ui } from "../ui/theme";

interface Props {
  hostId: string;
  chatId: number;
  running: boolean;
  stopping: boolean;
  onSend: (text: string) => Promise<void>;
  onTell: (text: string) => Promise<void>;
  onQueue: (text: string) => Promise<void>;
  onCancel: () => Promise<void>;
  /** 送れない理由（あれば送る・伝える・送信待ちへを押せなくし、理由を出す。止めるは押せる） */
  blocked?: string;
}

export function Composer({ hostId, chatId, running, stopping, onSend, onTell, onQueue, onCancel, blocked }: Props) {
  const [drafts, updateDrafts] = useHostDrafts(hostId);
  const text = drafts.chats[String(chatId)] ?? "";
  const setText = (next: string) => updateDrafts((d) => withChatText(d, chatId, next));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, fn: () => Promise<void>, clear = true) => {
    setBusy(name);
    setError(null);
    try {
      await fn();
      if (clear) setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  // 送れない間は空と同じに押せなくする
  const t = blocked ? "" : text.trim();
  return (
    <View style={{ padding: 10, gap: 8, borderTopWidth: 1, borderColor: "#363d40" }}>
      <TextInput style={[ui.input, { maxHeight: 140 }]} multiline placeholder={running ? "作業中に伝える・送信待ちに入れる" : "指示を書く"} placeholderTextColor="#666" value={text} onChangeText={setText} />
      <View style={ui.row}>
        {running ? (
          <>
            <Button label={stopping ? "止めています…" : "止める"} danger disabled={stopping} busy={busy === "cancel"} onPress={() => void run("cancel", onCancel, false)} />
            <Button label="送信待ちへ" disabled={!t} busy={busy === "queue"} onPress={() => void run("queue", () => onQueue(t))} style={{ flex: 1 }} />
            <Button primary label="伝える" disabled={!t} busy={busy === "tell"} onPress={() => void run("tell", () => onTell(t))} style={{ flex: 1 }} />
          </>
        ) : (
          <Button primary label="送る" disabled={!t} busy={busy === "send"} onPress={() => void run("send", () => onSend(t))} style={{ flex: 1 }} />
        )}
      </View>
      {blocked && <Text style={ui.muted}>{blocked}</Text>}
      {error && <Text style={ui.error}>{error}</Text>}
    </View>
  );
}
