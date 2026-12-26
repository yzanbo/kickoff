// ターミナル: 本体のシェルに WebSocket でつなぎ（Mac の画面のタブと同じシェルにもつなげる）、WebView の中の xterm.js に描く。
// 画面の下のキーの行に、スマホのキーボードにないキー（Esc・Tab・Ctrl+C・矢印）
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { WebView } from "react-native-webview";
import type { TerminalClientMessage } from "@shared/terminal/types";
import { authHeaders } from "../../../lib/hostApi";
import { createTerminalLink, type TerminalLink, type TerminalSize, type TerminalSocket } from "../../../lib/terminalLink";
import { useHostState } from "../../../state/useHostState";
import { terminalPageHtml, type TerminalPageMessage } from "../../../terminal/terminalPage";
import { Button } from "../../../ui/Button";
import { ConnectionNotice } from "../../../ui/ConnectionNotice";
import { colors, ui } from "../../../ui/theme";

// WebView の型は、既定の型の引数（undefined）だと props が never になる（react-native-webview 14 の型の都合）ので、空の追加の props で使う
const TerminalWebView = WebView<object>;

/** React Native の WebSocket は 3 つ目の引数で見出しを付けられる（型は DOM の WebSocket が先に効くので書き直す） */
type NativeWebSocket = new (url: string, protocols: string | string[] | null, options: { headers: Record<string, string> }) => TerminalSocket;

/** スマホのキーボードにないキー */
const KEYS: { label: string; data: string }[] = [
  { label: "Esc", data: "\x1b" },
  { label: "Tab", data: "\t" },
  { label: "Ctrl+C", data: "\x03" },
  { label: "Ctrl+D", data: "\x04" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "←", data: "\x1b[D" },
  { label: "→", data: "\x1b[C" },
];

export default function TerminalScreen() {
  const { host, key } = useLocalSearchParams<{ host: string; key: string }>();
  const router = useRouter();
  const { session, connection: hostConnection } = useHostState(host);
  const web = useRef<WebView<object>>(null);
  const connection = useRef<TerminalLink | null>(null);
  // ページの大きさ。描き直すのは、初めて分かったときだけ（つなぎ始めるため。そのあとの大きさは、つながりに渡す）
  const size = useRef<TerminalSize | null>(null);
  const [sized, setSized] = useState(false);
  const [status, setStatus] = useState("つないでいます…");
  const html = useMemo(() => terminalPageHtml({ background: colors.bg, foreground: colors.text }), []);

  const send = (m: TerminalClientMessage) => connection.current?.send(m);

  // ページの大きさが分かったらつなぐ（スマホが始めたシェルなら、その大きさにする。Mac の画面のタブは変えない = 本体が決める）
  useEffect(() => {
    if (!session || !sized || !size.current) return;
    const call = (fn: string, arg: string | number) => web.current?.injectJavaScript(`window.kickoffTerminal && window.kickoffTerminal.${fn}(${JSON.stringify(arg)}); true;`);
    const terminal = createTerminalLink(
      {
        link: session,
        open: ({ cols, rows }) => new (WebSocket as unknown as NativeWebSocket)(session.client.terminalSocketUrl(key, cols, rows), null, { headers: authHeaders(session.client.access.token) }),
        exists: async () => (await session.client.api("GET /api/terminals")).some((t) => t.key === key),
        onMessage: (m) => (m.type === "snapshot" ? call("reset", m.data) : m.type === "data" ? call("write", m.data) : call("exit", m.exit_code)),
        onStatus: setStatus,
      },
      size.current,
    );
    connection.current = terminal;
    return () => {
      connection.current = null;
      terminal.stop();
    };
  }, [session, key, sized]);

  const onMessage = (raw: string) => {
    const m = JSON.parse(raw) as TerminalPageMessage;
    if (m.type === "size") {
      size.current = { cols: m.cols, rows: m.rows };
      connection.current?.resize(size.current);
      setSized(true);
    } else if (m.type === "input") send({ type: "input", data: m.data });
  };

  const close = async () => {
    await session?.client.api("DELETE /api/terminals/:key", { params: { key } }).catch(() => {});
    router.back();
  };

  return (
    <View style={ui.screen}>
      <Stack.Screen options={{ title: "ターミナル" }} />
      <ConnectionNotice state={hostConnection} />
      {status ? <Text style={[ui.muted, { padding: 8 }]}>{status}</Text> : null}
      <TerminalWebView ref={web} originWhitelist={["*"]} source={{ html }} onMessage={(e) => onMessage(e.nativeEvent.data)} style={{ flex: 1, backgroundColor: colors.bg }} keyboardDisplayRequiresUserAction={false} />
      <ScrollView horizontal style={{ flexGrow: 0, borderTopWidth: 1, borderColor: colors.border }} contentContainerStyle={{ padding: 6, gap: 6 }}>
        {KEYS.map((k) => (
          <Pressable key={k.label} onPress={() => send({ type: "input", data: k.data })} style={[ui.button, { paddingVertical: 6 }]}>
            <Text style={ui.buttonText}>{k.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {key.startsWith("api:") && <Button label="このシェルを閉じる" danger onPress={() => void close()} style={{ margin: 8 }} />}
    </View>
  );
}
