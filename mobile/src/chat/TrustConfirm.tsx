// 入力欄の上の信頼の確かめ（パソコンと同じ文とボタン。文を押すと、見つけたもの（フックのコマンドなど）を全文で開く。見るだけの端末はボタンを出さない）
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { actionLabel, confirmActions, confirmText, trustRequestOf, type TrustAction, type TrustRequest } from "@shared/projectTrust/confirm";
import { foundSections, noFound, type TrustConfirm as Confirm } from "@shared/projectTrust/found";
import type { FoundConfig } from "@shared/projectTrust/types";
import { Button } from "../ui/Button";
import { colors, ui } from "../ui/theme";

export function TrustConfirm({ trustConfirm, found, providerLabel, onSend }: { trustConfirm: Confirm; found: FoundConfig; providerLabel: string; onSend: ((request: TrustRequest) => Promise<void>) | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<TrustAction | null>(null);
  const text = confirmText(trustConfirm, found, providerLabel);
  // 信頼するかを聞くときは作業場所の全部、MCP を聞くときは並べた MCP だけ（パソコンの「見つけたものを見る」と同じ）
  const sections = foundSections(trustConfirm.kind === "new_mcps" || trustConfirm.kind === "skipped_mcps" ? { ...noFound(), mcps: trustConfirm.mcps } : found);
  const press = async (action: TrustAction, send: (request: TrustRequest) => Promise<void>) => {
    setBusy(action);
    try {
      await send(trustRequestOf(action, trustConfirm, found));
    } catch (e) {
      Alert.alert("決められませんでした", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={[ui.card, { marginHorizontal: 12, marginBottom: 8, borderColor: colors.warn }]}>
      <Pressable onPress={() => setOpen(!open)} disabled={sections.length === 0} accessibilityHint="押すと、見つけたものを全文で見る">
        <Text style={[ui.text, { fontWeight: "600" }]}>{text.title}</Text>
        {text.mcps && <Text style={ui.text}>{text.mcps}</Text>}
        {text.note && <Text style={ui.muted}>{text.note}</Text>}
        {sections.length > 0 && <Text style={{ color: colors.accent, marginTop: 4 }}>{open ? "閉じる" : "見つけたものを見る"}</Text>}
      </Pressable>
      {open && (
        <ScrollView style={{ maxHeight: 260 }}>
          {sections.map((section) => (
            <View key={section.title} style={{ marginBottom: 8 }}>
              <Text style={[ui.text, { fontWeight: "600" }]}>{section.title}</Text>
              {section.rows.map((row, i) => (
                <View key={i} style={{ marginTop: 2 }}>
                  <Text style={ui.text}>
                    {row.head}
                    {row.file && <Text style={ui.muted}>　{row.file}</Text>}
                  </Text>
                  {row.code && <Text style={[ui.muted, { fontFamily: "monospace" }]}>{row.code}</Text>}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
      {onSend && (
        <View style={ui.row}>
          {confirmActions(trustConfirm).map((action, i) => (
            <Button key={action} primary={i === 0} label={actionLabel(action, trustConfirm)} busy={busy === action} disabled={busy !== null} onPress={() => void press(action, onSend)} style={{ flex: 1 }} />
          ))}
        </View>
      )}
    </View>
  );
}
