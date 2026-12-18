import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { askPickOptions, type AskPick } from "@shared/ai/askPick";
import { providerCan } from "@shared/ai/providers";
import { arrivalAction, DRAFT_SUMMARY_TEXTS, locateSource, summaryBlockReason, summaryTarget, type SummaryTarget } from "@shared/composer/draftSummaryFlow";
import { createSummaryStore, type SummaryRequest } from "@shared/composer/summaryStore";
import { errorMessage } from "@shared/foundation/errors";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { readSetting } from "@/foundation/ui/storage";
import { useCell } from "@/foundation/ui/store";
import { askApi, useProviderStatus } from "@/features/ai/ui";
import { subscribeDraftEvents, type ComposerDraft } from "@/features/composer/ui/composerDraft";
import { isShownField, replaceInField } from "@/features/composer/ui/fieldEdit";
import { composerKeys } from "@/features/composer/ui/keys";
import { storage } from "@/features/composer/ui/storage";

/** 案の欄の印（入力欄の枠のキーはここから来たキーを見ない） */
export const PROPOSAL_SELECTOR = ".draft-summary-proposal";

/** ウィンドウの要約の店（ウィンドウごとに 1 つ） */
const summaryStore = createSummaryStore();

let listening = false;
/** 書きかけの知らせを店に当てる（初めて入力欄を描いたときに 1 回だけ。それより前は店が空なので、受けなくてよい） */
function listenDraftEvents() {
  if (listening) return;
  listening = true;
  subscribeDraftEvents(summaryStore.apply);
}

/** 頼み方（null = 本体。欄の AI の軽いモデル・深さは AI の既定） */
export interface SummaryAsk {
  pick: AskPick | null;
  instruction: string | null;
}

/**
 * 入力欄の要約の状態と操作（入力欄 1 つにつき 1 つ）。頼む・届いた答えを決める・案で置き換える・作り直す・やめる。
 * 答えが届いた時に描かれていれば、この欄が 1 回だけ決める（見ている・確かめずに置き換える・頼んだ文がある・変換中でない ならすぐ入れる）。
 * 描かれていなければ案として残り、戻ってきたときは案を描くだけで決め直さない（勝手に置き換えない）
 */
export function useDraftSummary({
  draft,
  textareaRef,
  rootRef,
  provider,
  text,
  setText,
}: {
  draft: ComposerDraft;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  provider: ProviderId;
  /** いまの書きかけの文 */
  text: string;
  setText: (text: string) => void;
}) {
  const id = draft.id;
  const entry = useCell(summaryStore.cell, (m) => m.get(id));
  // 状態は読むだけ（読み込みは画面のほかの所が頼む）。まだ分からない間は聞ける扱いにし、聞けなければルートの断りを出す
  const status = useProviderStatus(provider);
  const askable = status ? status.capabilities.includes("ask") : providerCan(provider, "ask");
  const providerLabel = PROVIDER_LABELS[provider];
  const composing = useRef(false);

  useEffect(listenDraftEvents, []);

  // 届いた答えを決める受け手になる（変換中に届いたら、変換が終わってから決め直す）
  useEffect(() => {
    const el = textareaRef.current;
    const onStart = () => (composing.current = true);
    const onEnd = () => {
      composing.current = false;
      summaryStore.settle(id);
    };
    el?.addEventListener("compositionstart", onStart);
    el?.addEventListener("compositionend", onEnd);
    const off = summaryStore.receive(id, (request, summary) => {
      const field = textareaRef.current;
      const current = field?.value ?? draft.read().text;
      const located = locateSource(current, request.source);
      const looking = Boolean(field && isShownField(field) && document.hasFocus() && rootRef.current?.contains(document.activeElement));
      const action = arrivalAction({
        located: located !== null,
        autoReplace: readSetting(storage.settings.summaryAutoReplace),
        looking,
        composing: composing.current,
        holdIfTyped: false,
        typedSince: false,
      });
      // 打っていた所のキャレットは、置き換えで伸び縮みした分だけずらして戻す（打ち続けても文字の位置がずれない）
      if (action === "apply" && field && located) replaceInField(field, located, summary, setText, { keepCaret: true });
      return action;
    });
    return () => {
      el?.removeEventListener("compositionstart", onStart);
      el?.removeEventListener("compositionend", onEnd);
      off();
      // 残さない書きかけ（開くたびに名前が変わる）の案は、欄が消えたら戻れないので消す
      if (id.startsWith("memory:")) summaryStore.remove(id);
    };
  }, [id, draft, textareaRef, rootRef, setText]);

  // 失敗の文は、次に打ったら消す
  const lastText = useRef(text);
  useEffect(() => {
    if (lastText.current === text) return;
    lastText.current = text;
    if (summaryStore.cell.get().get(id)?.phase === "failed") summaryStore.remove(id);
  }, [id, text]);

  /** いまの欄の、要約する所（選んでいればそこ） */
  const targetNow = (): SummaryTarget | null => {
    const el = textareaRef.current;
    const value = el?.value ?? draft.read().text;
    return summaryTarget(value, el ? { start: el.selectionStart, end: el.selectionEnd } : { start: 0, end: 0 });
  };

  /** 頼む（range を渡せば、そこを要約する。右クリックした時の範囲など） */
  const run = (ask: SummaryAsk, target: SummaryTarget | null = targetNow()) => {
    const askedProvider = ask.pick?.provider ?? provider;
    const reason = summaryBlockReason({ target, askable: ask.pick ? true : askable, providerLabel });
    if (reason !== null || target === null) return failNow(reason ?? DRAFT_SUMMARY_TEXTS.empty, ask, target);
    const request: SummaryRequest = { source: { start: target.start, text: target.text }, pick: ask.pick, instruction: ask.instruction };
    const seq = summaryStore.start(id, request);
    // ボタン・メニュー・パネルから頼んでも、続けて打てるよう文の欄にピントを戻す（届いた時の「見ている」もこれで合う）
    textareaRef.current?.focus();
    const options = ask.pick ? askPickOptions(askedProvider, ask.pick) : null;
    void askApi("POST /api/providers/:providerId/draft-summary", {
      params: { providerId: askedProvider },
      body: {
        text: target.text,
        // 本体は model_id を省く（軽いモデル）。▾ で選んだときは null（AI の既定）も送る。深さは省かず null を送る（省くと Claude が low になる）
        ...(options ? { model_id: options.modelId, effort: options.effort } : {}),
        ...(ask.instruction ? { instruction: ask.instruction } : {}),
      },
    })
      .then((res) => summaryStore.arrive(seq, res.summary))
      .catch((e: unknown) => summaryStore.fail(seq, errorMessage(e)));
  };

  /** 頼めない理由を失敗の文として出す（キー・右クリックから頼んだとき。ボタンは押せなくしている） */
  const failNow = (message: string, ask: SummaryAsk, target: SummaryTarget | null) => {
    const seq = summaryStore.start(id, { source: { start: target?.start ?? 0, text: target?.text ?? "" }, pick: ask.pick, instruction: ask.instruction });
    summaryStore.fail(seq, message);
  };

  /** 案の文で、要約に出した所を置き換える（その所がなくなっていれば入れずに知らせる） */
  const applyProposal = () => {
    const now = summaryStore.cell.get().get(id);
    const el = textareaRef.current;
    if (now?.phase !== "ready" || !el) return;
    const located = locateSource(el.value, now.request.source);
    if (!located) return summaryStore.markChanged(id);
    replaceInField(el, located, now.edited ?? now.summary, setText);
    summaryStore.remove(id);
  };

  /** 同じ所・同じ頼み方で作り直す（所が動いていれば、いまの所で頼む） */
  const regenerate = () => {
    const now = summaryStore.cell.get().get(id);
    if (!now || now.phase === "waiting" || now.phase === "arrived") return;
    const located = locateSource(textareaRef.current?.value ?? draft.read().text, now.request.source);
    if (!located) return summaryStore.markChanged(id);
    run({ pick: now.request.pick, instruction: now.request.instruction }, { ...located, text: now.request.source.text });
  };

  /** 枠の中のキー: 要約のキー（文を書く欄で）。扱ったら true */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (e.defaultPrevented || !matchKeyOf(e, composerKeys.summarize) || !(e.target instanceof HTMLTextAreaElement)) return false;
    consumeKey(e);
    if (entry?.phase !== "waiting") run({ pick: null, instruction: null });
    return true;
  };

  /** ボタンを押せない理由（全体の文で決める。選んだ範囲は押した時に決める） */
  const blockReason = entry?.phase === "waiting" ? null : summaryBlockReason({ target: summaryTarget(text, { start: 0, end: 0 }), askable, providerLabel });

  return {
    entry,
    provider,
    providerLabel,
    askable,
    waiting: entry?.phase === "waiting" || entry?.phase === "arrived",
    blockReason,
    error: entry?.phase === "failed" ? DRAFT_SUMMARY_TEXTS.failed(entry.message) : null,
    run,
    targetNow,
    applyProposal,
    regenerate,
    edit: (value: string) => summaryStore.edit(id, value),
    dismiss: () => summaryStore.remove(id),
    /** 送った（案・失敗を消す） */
    forget: () => summaryStore.remove(id),
    onKeyDown,
    /** 文の欄にピントを戻す（案の欄を閉じたあと） */
    focusField: () => textareaRef.current?.focus(),
  };
}

export type DraftSummaryState = ReturnType<typeof useDraftSummary>;
