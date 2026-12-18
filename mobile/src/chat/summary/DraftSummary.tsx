// スマホの入力欄の要約の部品: 入力欄のすぐ下の要約の行（［要約］［▾］。下のボタンは状態で変わるので、どの状態でも同じ所に出すため自分の行に置く）・
// 案の欄（直せる文・置き換える / 作り直す / やめる・「次回から確かめずに置き換える」）・「要約に置き換えました ／ 元に戻す」の知らせ・失敗の文。
// ［要約］はそのまま要約し、シートは［▾］を押したときだけ開く
import { useState } from "react";
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from "react-native";
import { DRAFT_SUMMARY_TEXTS } from "@shared/composer/draftSummaryFlow";
import { setSummaryAutoReplace } from "../../state/summaryPrefs";
import { Button } from "../../ui/Button";
import { colors, ui } from "../../ui/theme";
import { SummarySheet } from "./SummarySheet";
import type { DraftSummaryState } from "./useDraftSummary";

/** 案の欄（入力欄の上に置く） */
export function SummaryProposal({ s }: { s: DraftSummaryState }) {
  const [always, setAlways] = useState(false);
  const entry = s.entry;
  if (entry?.phase !== "ready") return null;
  const apply = () => {
    if (always) setSummaryAutoReplace(true);
    s.applyProposal();
  };
  return (
    <View style={[ui.card, { gap: 8 }]}>
      <Text style={[ui.muted, { fontWeight: "600" }]}>要約の案</Text>
      {entry.changed && <Text style={[ui.muted, { color: colors.warn }]}>{DRAFT_SUMMARY_TEXTS.changed}</Text>}
      <TextInput accessibilityLabel="要約の案" style={[ui.input, { maxHeight: 180 }]} multiline value={entry.edited ?? entry.summary} onChangeText={s.edit} />
      <View style={[ui.row, { justifyContent: "space-between" }]}>
        <Text style={[ui.muted, { flex: 1 }]}>次回から確かめずに置き換える</Text>
        <Switch accessibilityLabel="次回から確かめずに置き換える" value={always} onValueChange={setAlways} />
      </View>
      <View style={[ui.row, { justifyContent: "flex-end" }]}>
        <Button label="やめる" onPress={s.dismiss} />
        <Button label="作り直す" onPress={s.regenerate} />
        <Button primary label="置き換える" onPress={apply} />
      </View>
    </View>
  );
}

/** 入力欄のすぐ下の要約の行と、「元に戻す」の知らせ・失敗の文 */
export function SummaryRow({ s }: { s: DraftSummaryState }) {
  const [sheet, setSheet] = useState(false);
  const disabled = s.waiting || s.blockReason !== null || !s.client;
  return (
    <View style={{ gap: 4 }}>
      <View style={[ui.row, { gap: 6 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={DRAFT_SUMMARY_TEXTS.button}
          accessibilityHint={s.blockReason ?? undefined}
          disabled={disabled}
          onPress={() => s.run({ pick: null, instruction: null })}
          style={({ pressed }) => [chip, pressed && { backgroundColor: colors.hover }, disabled && { opacity: 0.5 }]}
        >
          {s.waiting ? <ActivityIndicator size="small" color={colors.text} /> : null}
          <Text style={[ui.text, { fontSize: 13 }]}>{s.waiting ? DRAFT_SUMMARY_TEXTS.waiting : DRAFT_SUMMARY_TEXTS.button}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={DRAFT_SUMMARY_TEXTS.pick}
          disabled={s.waiting || !s.client}
          onPress={() => setSheet(true)}
          hitSlop={6}
          style={({ pressed }) => [chip, pressed && { backgroundColor: colors.hover }, (s.waiting || !s.client) && { opacity: 0.5 }]}
        >
          <Text style={[ui.text, { fontSize: 13 }]}>▾</Text>
        </Pressable>
        {/* 空のときは理由を出さない（打てば分かる）。AI が分からない・頼めない・長すぎるは出す */}
        {s.blockReason !== null && s.blockReason !== DRAFT_SUMMARY_TEXTS.empty && (
          <Text style={[ui.muted, { flex: 1, fontSize: 12 }]} numberOfLines={2}>
            {s.blockReason}
          </Text>
        )}
      </View>
      {s.undo && (
        <View style={[ui.row, { gap: 8 }]}>
          <Text style={ui.muted}>{DRAFT_SUMMARY_TEXTS.replaced}</Text>
          <Pressable accessibilityRole="button" onPress={s.undoReplace} hitSlop={8}>
            <Text style={[ui.muted, { color: colors.accent, fontWeight: "600" }]}>{DRAFT_SUMMARY_TEXTS.undo}</Text>
          </Pressable>
        </View>
      )}
      {s.error && <Text style={ui.error}>{s.error}</Text>}
      {sheet && <SummarySheet s={s} onClose={() => setSheet(false)} />}
    </View>
  );
}

const chip = { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 } as const;
