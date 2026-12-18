// スマホの入力欄の要約の状態と操作（入力欄 1 つにつき 1 つ）。決まりと店の作りはパソコンと同じ @shared/composer（draftSummaryFlow・summaryStore）。
// 答えが届いた時に描かれていれば、この欄が 1 回だけ決める。スマホは変換中かを知れないので、頼んでから文が変わっていたら案で待つ（holdIfTyped）。
// TextInput には ⌘Z がないので、置き換えたら前の文を覚え「元に戻す」を少しの間出す
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, type TextInputSelectionChangeEvent } from "react-native";
import { useFocusEffect } from "expo-router";
import { askPickOptions, type AskPick } from "@shared/ai/askPick";
import { providerCan } from "@shared/ai/providers";
import { arrivalAction, DRAFT_SUMMARY_TEXTS, locateSource, summaryBlockReason, summaryTarget, type SummaryTarget } from "@shared/composer/draftSummaryFlow";
import { spliceText, type TextRange } from "@shared/composer/spliceText";
import { createSummaryStore, type SummaryRequest } from "@shared/composer/summaryStore";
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

/** 失敗の文（古い Mac の Kickoff は端末に開いていないルートを device_forbidden で断る） */
export function failureText(e: unknown): string {
  if (e instanceof ApiError && e.code === "device_forbidden") return API_MISMATCH_LABELS.host_too_old;
  return e instanceof Error ? e.message : String(e);
}

export function useDraftSummary({
  client,
  summaryKey,
  provider,
  unknownProvider,
  text,
  setText,
}: {
  client: HostApi | null;
  summaryKey: string;
  /** 欄の AI（分からなければ null = 押せない） */
  provider: ProviderId | null;
  /** AI が分からないときの理由 */
  unknownProvider: string;
  text: string;
  setText: (text: string) => void;
}) {
  const entry = useSyncExternalStore(store.cell.subscribe, () => store.cell.get().get(summaryKey));
  const selection = useRef<TextRange>({ start: 0, end: 0 });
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

  // 「元に戻す」は少しの間だけ出し、その間に書き換えたら消す（書いた分を前の文で消さない）
  useEffect(() => {
    if (!undo) return;
    if (text !== undo.after) return setUndo(null);
    const timer = setTimeout(() => setUndo(null), UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [undo, text]);

  // 失敗の文は、次に打ったら消す
  const lastText = useRef(text);
  useEffect(() => {
    if (lastText.current === text) return;
    lastText.current = text;
    if (store.cell.get().get(summaryKey)?.phase === "failed") store.remove(summaryKey);
  }, [summaryKey, text]);

  const askable = provider !== null && providerCan(provider, "ask");
  const providerLabel = provider ? PROVIDER_LABELS[provider] : "";
  const targetNow = (): SummaryTarget | null => summaryTarget(textRef.current, selection.current);

  const run = (ask: SummaryAsk, target: SummaryTarget | null = targetNow()) => {
    const askedProvider = ask.pick?.provider ?? provider;
    if (!client || askedProvider === null) return;
    const reason = summaryBlockReason({ target, askable: ask.pick ? true : askable, providerLabel });
    if (reason !== null || target === null) return;
    const request: SummaryRequest = { source: { start: target.start, text: target.text }, pick: ask.pick, instruction: ask.instruction };
    const seq = store.start(summaryKey, request);
    askedTexts.set(summaryKey, textRef.current);
    setUndo(null);
    const options = ask.pick ? askPickOptions(askedProvider, ask.pick) : null;
    void client
      .api("POST /api/providers/:providerId/draft-summary", {
        params: { providerId: askedProvider },
        body: {
          text: target.text,
          // 本体は model_id を省く（軽いモデル）。▾ で選んだときは null（AI の既定）も送る。深さは省かず null を送る（省くと Claude が low になる）
          ...(options ? { model_id: options.modelId, effort: options.effort } : {}),
          ...(ask.instruction ? { instruction: ask.instruction } : {}),
        },
      })
      .then((res) => store.arrive(seq, res.summary))
      .catch((e: unknown) => store.fail(seq, failureText(e)));
  };

  /** 案の文で、要約に出した所を置き換える（その所がなくなっていれば入れずに知らせる） */
  const applyProposal = () => {
    const now = store.cell.get().get(summaryKey);
    if (now?.phase !== "ready") return;
    const located = locateSource(textRef.current, now.request.source);
    if (!located) return store.markChanged(summaryKey);
    replace(textRef.current, located, now.edited ?? now.summary);
    store.remove(summaryKey);
  };

  /** 同じ所・同じ頼み方で作り直す（所が動いていれば、いまの所で頼む） */
  const regenerate = () => {
    const now = store.cell.get().get(summaryKey);
    if (!now || now.phase === "waiting" || now.phase === "arrived") return;
    const located = locateSource(textRef.current, now.request.source);
    if (!located) return store.markChanged(summaryKey);
    run({ pick: now.request.pick, instruction: now.request.instruction }, { ...located, text: now.request.source.text });
  };

  const waiting = entry?.phase === "waiting" || entry?.phase === "arrived";
  /** ボタンを押せない理由（全体の文で決める。選んだ範囲は押した時に決める） */
  const blockReason = waiting ? null : provider === null ? unknownProvider : summaryBlockReason({ target: summaryTarget(text, { start: 0, end: 0 }), askable, providerLabel });

  return {
    client,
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
      selection.current = e.nativeEvent.selection;
    },
  };
}

export type DraftSummaryState = ReturnType<typeof useDraftSummary>;
