// 入力欄の上の信頼の帯（パソコンと同じ文とボタン。帯を押すと、見つけたもの（フックのコマンドなど）を全文で開く。見るだけの端末はボタンを出さない）
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { actionLabel, bannerActions, bannerText, trustRequestOf, type TrustAction, type TrustRequest } from "@shared/projectTrust/banner";
import { foundSections, noFound, type TrustBanner } from "@shared/projectTrust/found";
import type { FoundConfig } from "@shared/projectTrust/types";
import { Button } from "../ui/Button";
import { colors, ui } from "../ui/theme";

export function TrustBand({ banner, found, providerLabel, onSend }: { banner: TrustBanner; found: FoundConfig; providerLabel: string; onSend: ((request: TrustRequest) => Promise<void>) | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<TrustAction | null>(null);
  const text = bannerText(banner, found, providerLabel);
  // 信頼の帯は作業場所の全部、MCP の帯は帯に並べた MCP だけ（パソコンの「見つけたものを見る」と同じ）
  const sections = foundSections(banner.kind === "new_mcps" || banner.kind === "skipped_mcps" ? { ...noFound(), mcps: banner.mcps } : found);
  const press = async (action: TrustAction, send: (request: TrustRequest) => Promise<void>) => {
    setBusy(action);
    try {
      await send(trustRequestOf(action, banner, found));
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
          {bannerActions(banner).map((action, i) => (
            <Button key={action} primary={i === 0} label={actionLabel(action, banner)} busy={busy === action} disabled={busy !== null} onPress={() => void press(action, onSend)} style={{ flex: 1 }} />
          ))}
        </View>
      )}
    </View>
  );
}
