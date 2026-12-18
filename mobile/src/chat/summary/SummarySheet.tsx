// ［▾］から出す下のシート: 要約に使う AI・モデル・推論の深さ・要約の指示と［この設定で要約］（パソコンの ▾ のパネルと同じ中身）。
// 開いた時に本体へ askable・models・ask-default を読む。選んだものは保存しない（閉じたら欄の AI の軽いモデルに戻る）。
// 「確かめずに置き換える」もここで切り替える（パソコンは設定の「表示」。スマホは端末で 1 つ）
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { sanitizeCustomEffort } from "@shared/ai/askPick";
import { ASK_INSTRUCTION_MAX_CHARS, type AskableProvider } from "@shared/ai/contract";
import { providerCan } from "@shared/ai/providers";
import type { ModelOption, ProviderAskDefault } from "@shared/ai/types";
import { DRAFT_SUMMARY_TEXTS } from "@shared/composer/draftSummaryFlow";
import { EFFORT_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { useSummaryAutoReplace } from "../../state/summaryPrefs";
import { Button } from "../../ui/Button";
import { colors, ui } from "../../ui/theme";
import { failureText, type DraftSummaryState } from "./useDraftSummary";

/** 選ばない（AI の既定に任せる）を表す値 */
const UNSET = "";

export function SummarySheet({ s, onClose }: { s: DraftSummaryState; onClose: () => void }) {
  const api = s.client?.api;
  const [askable, setAskable] = useState<AskableProvider[] | null>(null);
  const [picked, setPicked] = useState<ProviderId | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [askDefault, setAskDefault] = useState<ProviderAskDefault | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [effortPick, setEffort] = useState<EffortLevel | null>(null);
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [autoReplace, setAutoReplace] = useSummaryAutoReplace();

  useEffect(() => {
    if (!api) return;
    void api("GET /api/providers/askable").then(setAskable, (e: unknown) => setError(failureText(e)));
  }, [api]);

  const ids = askable?.map((p) => p.id) ?? [];
  const provider = picked !== null && ids.includes(picked) ? picked : s.provider !== null && ids.includes(s.provider) ? s.provider : (ids[0] ?? null);
  const supportsModels = provider !== null && providerCan(provider, "models");

  // AI が替わったら、その AI のモデルの一覧と［要約］だけで使うモデルを読み直す（前の AI で選んだモデル・深さは消す）
  useEffect(() => {
    setModel(null);
    setEffort(null);
    setModels([]);
    setAskDefault(null);
    if (!api || provider === null) return;
    let live = true;
    const params = { providerId: provider };
    if (providerCan(provider, "models")) void api("GET /api/providers/:providerId/models", { params }).then((m) => live && setModels(m), () => undefined);
    void api("GET /api/providers/:providerId/ask-default", { params }).then((d) => live && setAskDefault(d), () => undefined);
    return () => void (live = false);
  }, [api, provider]);

  const effort = sanitizeCustomEffort(effortPick, model, models);
  const selected = model ? models.find((m) => m.value === model) : undefined;
  const efforts = selected ? selected.efforts : [...new Set(models.flatMap((m) => m.efforts))];
  // 頼めない（文が空・長すぎる）ときは、理由をシートに出して閉じない
  const submit = () => {
    if (provider === null) return;
    const reason = s.run({ pick: { provider, model, effort }, instruction: instruction.trim() || null });
    if (reason !== null) setError(reason);
    else onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="閉じる" onPress={onClose} style={{ flex: 1, backgroundColor: "#0008" }} />
      <View style={{ maxHeight: "88%", backgroundColor: colors.elev, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: 1, borderColor: colors.border }}>
        <ScrollView contentContainerStyle={[ui.pad, { paddingBottom: 8 }]} keyboardShouldPersistTaps="handled">
          <Text style={ui.title}>{DRAFT_SUMMARY_TEXTS.pick}</Text>
          {askDefault?.model_label && <Text style={ui.muted}>［要約］だけを押すと {askDefault.model_label} で要約します。</Text>}
          <Label text="要約に使う AI" />
          <Chips value={provider ?? UNSET} options={(askable ?? []).map((p) => ({ value: p.id, label: p.label }))} onPick={(v) => setPicked(v as ProviderId)} empty={askable === null ? "読み込み中…" : "要約を頼める AI がありません"} />
          {supportsModels ? (
            <>
              <Label text="モデル" />
              <Chips value={model ?? UNSET} options={[{ value: UNSET, label: "AI の既定に任せる" }, ...models.map((m) => ({ value: m.value, label: m.label }))]} onPick={(v) => setModel(v || null)} />
              <Label text="推論の深さ" />
              <Chips value={effort ?? UNSET} options={[{ value: UNSET, label: "指定しない（モデルの既定）" }, ...efforts.map((e) => ({ value: e, label: EFFORT_LABELS[e] }))]} onPick={(v) => setEffort((v || null) as EffortLevel | null)} />
            </>
          ) : (
            provider !== null && <Text style={ui.muted}>モデル・推論の深さ: AI の既定に任せる</Text>
          )}
          <Label text="要約の指示" />
          <TextInput style={ui.input} placeholder="例: もっと短く・英語で" placeholderTextColor="#666" value={instruction} onChangeText={setInstruction} maxLength={ASK_INSTRUCTION_MAX_CHARS} />
          <View style={[ui.row, { justifyContent: "space-between", marginTop: 4 }]}>
            <Text style={[ui.text, { flex: 1 }]}>確かめずに置き換える</Text>
            <Switch accessibilityLabel="確かめずに置き換える" value={autoReplace} onValueChange={setAutoReplace} />
          </View>
          <Text style={[ui.muted, { fontSize: 12 }]}>オンでも、待つ間に打っていたら案で待ちます。</Text>
          {error && <Text style={ui.error}>{error}</Text>}
        </ScrollView>
        <View style={[ui.row, { padding: 16, paddingTop: 8, justifyContent: "flex-end" }]}>
          <Button label="やめる" onPress={onClose} />
          <Button primary label="この設定で要約" disabled={provider === null || s.waiting} onPress={submit} />
        </View>
      </View>
    </Modal>
  );
}

function Label({ text }: { text: string }) {
  return <Text style={[ui.muted, { fontWeight: "600", marginTop: 6 }]}>{text}</Text>;
}

/** 選択肢のチップ（折り返して並べる。選んでいるものを塗る） */
function Chips({ value, options, onPick, empty }: { value: string; options: readonly { value: string; label: string }[]; onPick: (v: string) => void; empty?: string }) {
  if (options.length === 0) return <Text style={ui.muted}>{empty ?? ""}</Text>;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onPick(o.value)}
          style={{ borderWidth: 1, borderColor: o.value === value ? colors.accent : colors.border, backgroundColor: o.value === value ? colors.accent : "transparent", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}
        >
          <Text style={[ui.text, { fontSize: 13 }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
