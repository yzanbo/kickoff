import type { HostSession } from "../../state/hostSession";
// スマホの入力欄の要約の状態と操作（入力欄 1 つにつき 1 つ）。決まりと店の作りはパソコンと同じ @shared/composer（draftSummaryFlow・summaryStore）。
// 答えが届いた時に描かれていれば、この欄が 1 回だけ決める。スマホは変換中かを知れないので、頼んでから文が変わっていたら案で待つ（holdIfTyped）。
// TextInput には ⌘Z がないので、置き換えたら前の文を覚え「元に戻す」を少しの間出す
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, AppState, type TextInputSelectionChangeEvent } from "react-native";
import { useFocusEffect } from "expo-router";
import { askPickOptions, type AskPick } from "@shared/ai/askPick";
import { providerCan } from "@shared/ai/providers";
import { arrivalAction, DRAFT_SUMMARY_TEXTS, locateSource, summaryBlockReason, summaryTarget, type SummaryTarget } from "@shared/composer/draftSummaryFlow";
import { spliceText, type TextRange } from "@shared/composer/spliceText";
import { createSummaryStore, type SummaryEntry, type SummaryRequest } from "@shared/composer/summaryStore";
import { API_MISMATCH_LABELS } from "@shared/foundation/api/version";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { ApiError, type HostApi } from "../../lib/hostApi";
import { readSummaryAutoReplace } from "../../state/summaryPrefs";

/** アプリの要約の店（アプリを開いている間だけ覚える。鍵は summaryKeyOf） */
const store = createSummaryStore();
/** 頼んだ時の欄の文（届いた時に「頼んでから打ったか」を比べる。鍵は店と同じ） */
const askedTexts = new Map<string, string>();

/** 店の鍵（本体ごと・欄ごと。chatId が null なら新しいチャットの画面） */
export const summaryKeyOf = (hostId: string, chatId: number | null) => (chatId === null ? `${hostId}:newChat` : `${hostId}:chat:${chatId}`);

/** 「元に戻す」を出しておく時間（その間に書き換えたら消す） */
export const UNDO_NOTICE_MS = 5000;

/** 頼み方（null = 本体。欄の AI の軽いモデル・深さは AI の既定） */
export interface SummaryAsk {
  pick: AskPick | null;
  instruction: string | null;
}

/** 手で直した案を消してよいか確かめる（直していなければ聞かずに進む。パソコンと同じ決まり） */
function confirmDropEdit(entry: SummaryEntry | undefined, action: string): Promise<boolean> {
  if (entry?.phase !== "ready" || entry.edited === null || entry.edited === entry.summary) return Promise.resolve(true);
  return new Promise((resolve) =>
    Alert.alert("直した文は消えます", `要約の案を手で直しています。${action}と、直した文は消えます。`, [
      { text: "キャンセル", style: "cancel", onPress: () => resolve(false) },
      { text: action, style: "destructive", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

/** 失敗の文（古い Mac の Kickoff は端末に開いていないルートを device_forbidden で断る） */
export function failureText(e: unknown): string {
  if (e instanceof ApiError && e.code === "device_forbidden") return API_MISMATCH_LABELS.host_too_old;
  return e instanceof Error ? e.message : String(e);
}

export function useDraftSummary({
  session,
  summaryKey,
  provider,
  unknownProvider,
  text,
  setText,
}: {
  session: HostSession | null;
  summaryKey: string;
  /** 欄の AI（分からなければ null = 押せない） */
  provider: ProviderId | null;
  /** AI が分からないときの理由 */
  unknownProvider: string;
  text: string;
  setText: (text: string) => void;
}) {
  const client = session?.client ?? null;
  const entry = useSyncExternalStore(store.cell.subscribe, () => store.cell.get().get(summaryKey));
  // 選んだ範囲（押せるかを選んだ範囲の長さで決めるため state に持つ）
  const [selection, setSelection] = useState<TextRange>({ start: 0, end: 0 });
  const textRef = useRef(text);
  textRef.current = text;
  const setTextRef = useRef(setText);
  setTextRef.current = setText;
  const focused = useRef(false);
  const [undo, setUndo] = useState<{ before: string; after: string } | null>(null);

  // 「見ている」= この画面が表に出ている（アプリが前にあるかは届いた時に AppState で見る）
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => void (focused.current = false);
    }, []),
  );

  // 届いた答えを決める受け手になる
  useEffect(
    () =>
      store.receive(summaryKey, (request, summary) => {
        const current = textRef.current;
        const located = locateSource(current, request.source);
        const asked = askedTexts.get(summaryKey);
        const action = arrivalAction({
          located: located !== null,
          autoReplace: readSummaryAutoReplace(),
          looking: focused.current && AppState.currentState === "active",
          composing: false,
          holdIfTyped: true,
          // 頼んだ時の文が分からない（画面を開き直した）ときも、打ったものとして案で待つ
          typedSince: asked !== current,
        });
        if (action === "apply" && located) replace(current, located, summary);
        return action;
      }),
    [summaryKey],
  );

  /** 要約に出した所を置き換え、前の文を「元に戻す」用に覚える */
  const replace = (current: string, range: TextRange, value: string) => {
    const next = spliceText(current, range, value).text;
    setTextRef.current(next);
    setUndo({ before: current, after: next });
  };

  // 「元に戻す」は少しの間だけ出し、その間に書き換えたら消す（書いた分を前の文で消さない。隠すだけだと、同じ文に打ち直したときにまた出る）
  if (undo && text !== undo.after) setUndo(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  // 失敗の文は、次に打ったら消す
  const lastText = useRef(text);
  useEffect(() => {
    if (lastText.current === text) return;
    lastText.current = text;
    if (store.cell.get().get(summaryKey)?.phase === "failed") store.remove(summaryKey);
  }, [summaryKey, text]);

  const askable = provider !== null && providerCan(provider, "ask");
  const providerLabel = provider ? PROVIDER_LABELS[provider] : "";
  const targetNow = (): SummaryTarget | null => summaryTarget(textRef.current, selection);

  /** ルートに頼み、答え・失敗を店の seq に返す */
  const send = (api: HostApi["api"], seq: number, providerId: ProviderId, request: SummaryRequest) => {
    const options = request.pick ? askPickOptions(providerId, request.pick) : null;
    void api("POST /api/providers/:providerId/draft-summary", {
      params: { providerId },
      body: {
        text: request.source.text,
        // 本体は model_id を省く（軽いモデル）。▾ で選んだときは null（AI の既定）も送る。深さは省かず null を送る（省くと Claude が low になる）
        ...(options ? { model_id: options.modelId, effort: options.effort } : {}),
        ...(request.instruction ? { instruction: request.instruction } : {}),
      },
    })
      .then((res) => store.arrive(seq, res.summary))
      .catch((e: unknown) => store.fail(seq, failureText(e)));
  };

  /** 頼む。頼めなければその理由を返す（シートはそれを出して閉じない）。手で直した案が出ていれば、消してよいか確かめてから頼む */
  const run = (ask: SummaryAsk, target: SummaryTarget | null = targetNow()): string | null => {
    const askedProvider = ask.pick?.provider ?? provider;
    if (!client || askedProvider === null) return unknownProvider;
    const reason = summaryBlockReason({ target, askable: ask.pick ? true : askable, providerLabel });
    if (reason !== null || target === null) return reason ?? DRAFT_SUMMARY_TEXTS.empty;
    const request: SummaryRequest = { source: { start: target.start, text: target.text }, pick: ask.pick, instruction: ask.instruction };
    void confirmDropEdit(store.cell.get().get(summaryKey), "新しく要約する").then((ok) => {
      if (!ok) return;
      const seq = store.start(summaryKey, request);
      askedTexts.set(summaryKey, textRef.current);
      setUndo(null);
      send(client.api, seq, askedProvider, request);
    });
    return null;
  };

  /** 案の文で、要約に出した所を置き換える（その所がなくなっていれば入れずに知らせる）。置き換えたら true */
  const applyProposal = (): boolean => {
    const now = store.cell.get().get(summaryKey);
    if (now?.phase !== "ready" || now.regen) return false;
    const located = locateSource(textRef.current, now.request.source);
    if (!located) {
      store.markChanged(summaryKey);
      return false;
    }
    replace(textRef.current, located, now.edited ?? now.summary);
    store.remove(summaryKey);
    return true;
  };

  /** 同じ所・同じ頼み方で作り直す（所が動いていれば、いまの所で頼む）。案は出したまま待ち、届いたら案の文を入れ替える（すぐ置き換えない） */
  const regenerate = () => {
    const now = store.cell.get().get(summaryKey);
    const askedProvider = now?.phase === "ready" ? (now.request.pick?.provider ?? provider) : null;
    if (now?.phase !== "ready" || now.regen || !client || askedProvider === null) return;
    const located = locateSource(textRef.current, now.request.source);
    if (!located) return store.markChanged(summaryKey);
    const request: SummaryRequest = { ...now.request, source: { start: located.start, text: now.request.source.text } };
    void confirmDropEdit(now, "作り直す").then((ok) => {
      const seq = ok ? store.regenerate(summaryKey, request) : null;
      if (seq !== null) send(client.api, seq, askedProvider, request);
    });
  };

  const waiting = entry?.phase === "waiting" || entry?.phase === "arrived" || (entry?.phase === "ready" && entry.regen !== null);
  /** ボタンを押せない理由（選んだ範囲があればその長さ、なければ全体で決める） */
  const blockReason = waiting ? null : provider === null ? unknownProvider : summaryBlockReason({ target: summaryTarget(text, selection), askable, providerLabel });

  return {
    session,
    entry,
    provider,
    providerLabel,
    askable,
    waiting,
    blockReason,
    error: entry?.phase === "failed" ? DRAFT_SUMMARY_TEXTS.failed(entry.message) : null,
    undo: undo !== null,
    run,
    targetNow,
    applyProposal,
    regenerate,
    edit: (value: string) => store.edit(summaryKey, value),
    dismiss: () => store.remove(summaryKey),
    /** 送った・書きかけを消した（案・失敗・「元に戻す」を消す） */
    forget: () => {
      store.remove(summaryKey);
      askedTexts.delete(summaryKey);
      setUndo(null);
    },
    undoReplace: () => {
      if (undo) setText(undo.before);
      setUndo(null);
    },
    /** TextInput の onSelectionChange に渡す（押した時に選んでいる所を要約する） */
    onSelectionChange: (e: TextInputSelectionChangeEvent) => {
      const { start, end } = e.nativeEvent.selection;
      setSelection((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    },
  };
}

export type DraftSummaryState = ReturnType<typeof useDraftSummary>;
