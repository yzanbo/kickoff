import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { askPickOptions, type AskPick } from "@shared/ai/askPick";
import { providerCan } from "@shared/ai/providers";
import { arrivalAction, DRAFT_SUMMARY_TEXTS, locateSource, summaryBlockReason, summaryTarget, type SummaryTarget } from "@shared/composer/draftSummaryFlow";
import type { TextRange } from "@shared/composer/spliceText";
import { createSummaryStore, type SummaryEntry, type SummaryRequest } from "@shared/composer/summaryStore";
import { errorMessage } from "@shared/foundation/errors";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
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

/** 案を手で直しているか（作り直す・新しく頼むと直した文が消えるので、確かめる） */
const hasEdit = (entry: SummaryEntry | undefined) => entry?.phase === "ready" && entry.edited !== null && entry.edited !== entry.summary;

/** 手で直した案を消してよいか確かめる（直していなければ聞かずに進む） */
async function confirmDropEdit(entry: SummaryEntry | undefined, action: string): Promise<boolean> {
  if (!hasEdit(entry)) return true;
  return (await confirm({ title: "直した文は消えます", message: `要約の案を手で直しています。${action}と、直した文は消えます。`, confirmLabel: action })) !== null;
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
  /** 答えを待っている（作り直しを待つ間も。もう一度頼めない） */
  const waiting = entry?.phase === "waiting" || entry?.phase === "arrived" || (entry?.phase === "ready" && entry.regen !== null);
  // 状態は読むだけ（読み込みは画面のほかの所が頼む）。まだ分からない間は聞ける扱いにし、聞けなければルートの断りを出す
  const status = useProviderStatus(provider);
  const askable = status ? status.capabilities.includes("ask") : providerCan(provider, "ask");
  const providerLabel = PROVIDER_LABELS[provider];
  const composing = useRef(false);
  // 文の欄の選んだ範囲（押せるかを選んだ範囲の長さで決めるため、描く中で読めるよう state に写す。ピントが外れても残る）
  const [selection, setSelection] = useState<TextRange>({ start: 0, end: 0 });
  // 頼めない理由（キー・右クリックから頼んだとき。店に入れると出ている案を消すので、この欄だけで持ち、次に打ったら消す）
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState(text);
  if (noticeText !== text) {
    setNoticeText(text);
    setNotice(null);
  }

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

  // 選んだ範囲を写す（選んだ・キャレットを動かした・文が変わった時）
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const read = () => setSelection((prev) => (prev.start === el.selectionStart && prev.end === el.selectionEnd ? prev : { start: el.selectionStart, end: el.selectionEnd }));
    read();
    const events = ["select", "selectionchange", "keyup", "pointerup"] as const;
    for (const name of events) el.addEventListener(name, read);
    return () => {
      for (const name of events) el.removeEventListener(name, read);
    };
  }, [textareaRef, text]);

  // 店の失敗の記録は、次に打ったら消す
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

  /** ルートに頼み、答え・失敗を店の seq に返す */
  const send = (seq: number, request: SummaryRequest) => {
    const askedProvider = request.pick?.provider ?? provider;
    const options = request.pick ? askPickOptions(askedProvider, request.pick) : null;
    void askApi("POST /api/providers/:providerId/draft-summary", {
      params: { providerId: askedProvider },
      body: {
        text: request.source.text,
        // 本体は model_id を省く（軽いモデル）。▾ で選んだときは null（AI の既定）も送る。深さは省かず null を送る（省くと Claude が low になる）
        ...(options ? { model_id: options.modelId, effort: options.effort } : {}),
        ...(request.instruction ? { instruction: request.instruction } : {}),
      },
    })
      .then((res) => summaryStore.arrive(seq, res.summary))
      .catch((e: unknown) => summaryStore.fail(seq, errorMessage(e)));
  };

  /**
   * 頼む（target を渡せば、そこを要約する。右クリックした時の範囲など）。頼めなければ理由を欄の下に出すだけで、出ている案は消さない。
   * 手で直した案が出ていれば、消してよいか確かめてから頼む
   */
  const run = (ask: SummaryAsk, target: SummaryTarget | null = targetNow()) => {
    const reason = summaryBlockReason({ target, askable: ask.pick ? true : askable, providerLabel });
    if (reason !== null || target === null) return setNotice(reason ?? DRAFT_SUMMARY_TEXTS.empty);
    setNotice(null);
    const request: SummaryRequest = { source: { start: target.start, text: target.text }, pick: ask.pick, instruction: ask.instruction };
    void confirmDropEdit(summaryStore.cell.get().get(id), "新しく要約する").then((ok) => {
      if (!ok) return;
      const seq = summaryStore.start(id, request);
      // ボタン・メニュー・パネルから頼んでも、続けて打てるよう文の欄にピントを戻す（届いた時の「見ている」もこれで合う）
      textareaRef.current?.focus();
      send(seq, request);
    });
  };

  /** 案の文で、要約に出した所を置き換える（その所がなくなっていれば入れずに知らせる）。置き換えたら true */
  const applyProposal = (): boolean => {
    const now = summaryStore.cell.get().get(id);
    const el = textareaRef.current;
    if (now?.phase !== "ready" || now.regen || !el) return false;
    const located = locateSource(el.value, now.request.source);
    if (!located) {
      summaryStore.markChanged(id);
      return false;
    }
    replaceInField(el, located, now.edited ?? now.summary, setText);
    summaryStore.remove(id);
    return true;
  };

  /**
   * 同じ所・同じ頼み方で作り直す（所が動いていれば、いまの所で頼む）。案は出したまま待ち、届いたら案の文を入れ替える
   * （「確かめずに置き換える」でもすぐ入れない）。手で直していれば、消してよいか確かめる
   */
  const regenerate = () => {
    const now = summaryStore.cell.get().get(id);
    if (now?.phase !== "ready" || now.regen) return;
    const located = locateSource(textareaRef.current?.value ?? draft.read().text, now.request.source);
    if (!located) return summaryStore.markChanged(id);
    const request: SummaryRequest = { ...now.request, source: { start: located.start, text: now.request.source.text } };
    void confirmDropEdit(now, "作り直す").then((ok) => {
      const seq = ok ? summaryStore.regenerate(id, request) : null;
      if (seq !== null) send(seq, request);
    });
  };

  /** 枠の中のキー: 要約のキー（文を書く欄で）。扱ったら true */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (e.defaultPrevented || !matchKeyOf(e, composerKeys.summarize) || !(e.target instanceof HTMLTextAreaElement)) return false;
    consumeKey(e);
    if (!waiting) run({ pick: null, instruction: null });
    return true;
  };

  /** ボタンを押せない理由（選んだ範囲があればその長さ、なければ全体で決める） */
  const blockReason = waiting ? null : summaryBlockReason({ target: summaryTarget(text, selection), askable, providerLabel });

  return {
    entry,
    provider,
    providerLabel,
    askable,
    waiting,
    blockReason,
    error: entry?.phase === "failed" ? DRAFT_SUMMARY_TEXTS.failed(entry.message) : notice,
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
