// 終了してよいかを聞くダイアログの文と、聞く流れ（作業中のチャットと、機能が登録した「終える前に聞くもの」）と、終わり方の見分け

/** ダイアログに名前を並べるチャットの数（超えた分は「ほか n 件」） */
const LISTED_CHATS = 5;

/**
 * 終わり方。user = ⌘Q・メニュー・Dock・AppleScript の quit（聞いてから終える）/ system = Mac の終了・再起動・ログアウト /
 * update = アプリの中の更新 / signal = kill -TERM・Ctrl+C（開発版の作り直し）。user のほかは聞かずに終える（聞くと Mac の終了を止める・聞く相手がいない）
 */
export type QuitReason = "user" | "system" | "update" | "signal";

/**
 * 届いた印から終わり方を決める（重なったら Mac の終了 → 更新 → シグナルの順: Mac の終了は、そこまでを保存して止めないと、
 * 動いている仕事が Mac に切られるため。更新はシグナルより先に必ず開き直す）
 */
export function quitReasonOf(seen: { system: boolean; update: boolean; signal: boolean }): QuitReason {
  if (seen.system) return "system";
  if (seen.update) return "update";
  return seen.signal ? "signal" : "user";
}

/** 終了してよいかを聞くダイアログ 1 つ分 */
export interface QuitQuestion {
  message: string;
  detail: string;
  /** 終える側のボタンの文（もう一方は「やめる」） */
  quitLabel: string;
}

/**
 * 終える前に聞くもの（機能がメインの部品の quitChecks で足し、src/app/desktop が並べて registerShutdown へ渡す。土台は機能を読まないため）。
 * 作業中のチャットは土台が先頭に持つ
 */
export interface QuitCheck<Core> {
  /** 終了の記録（shutdownTimeline）とログに出す名前 */
  name: string;
  /** いま聞くべきなら、ダイアログの文（null = 聞かない）。投げたら聞かない（コアが詰まっていても終えられるように） */
  ask(core: Core): Promise<QuitQuestion | null>;
  /**
   * 終了が決まったら、聞いた・聞かないにかかわらず、子やコアを止める前に待つ処理（終わり方で扱いを分けられる: Mac の終了は待ってもらえないので
   * まとめずに止め、ほかの終わり方では止めてまとめるなど）。終了の機能は土台にあり、機能の印（更新など）を読めないので、終わり方は土台が見分けて渡す
   */
  closing?(reason: QuitReason): Promise<void>;
  /** 終える前に待つ間（quitHold.ts。長くかかることがある）に入るとき、先に止めるもの（会議の録音など）。待つ間は、新しく始めさせない */
  beforeHold?(): Promise<void>;
  /** 待つ間に開き直した（始められるように戻す。止めたものは止めたまま） */
  onReopen?(): void;
}

/** 終了してよいかを聞くダイアログの見出しと本文（作業中のチャットの名前を LISTED_CHATS 件まで並べる） */
export function quitConfirmText(chats: readonly { title: string }[]): { message: string; detail: string } {
  const names = chats.slice(0, LISTED_CHATS).map((c) => `・${c.title}`);
  const rest = chats.length - LISTED_CHATS;
  return {
    message: `作業中のチャットが ${chats.length} 件あります`,
    detail: [...names, ...(rest > 0 ? [`ほか ${rest} 件`] : []), "", "終了すると作業が止まります。次に起動したときに、続けるかを聞きます。"].join("\n"),
  };
}

/** 作業中のチャットのダイアログ（なければ聞かない） */
export const runningChatsQuestion = (chats: readonly { title: string }[]): QuitQuestion | null => (chats.length === 0 ? null : { ...quitConfirmText(chats), quitLabel: "終了する" });

/** 登録の順に聞くものを集める（投げた・聞かないものは除く。1 つが詰まっても、ほかは聞く） */
export async function collectQuitQuestions<Core>(core: Core, checks: readonly QuitCheck<Core>[]): Promise<QuitQuestion[]> {
  const answers = await Promise.all(checks.map((check) => check.ask(core).catch(() => null)));
  return answers.filter((q): q is QuitQuestion => q !== null);
}

/**
 * 聞くものを 1 つのダイアログにまとめる（作業中のチャットと機能の問いが重なっても 1 回で聞く。どれかを「やめる」と分けて答える場面はないため）。
 * 終える側のボタンは後ろのもの（機能のボタンの方が「〇〇を止めて終了」のように、終えると何が起きるかを書くため）
 */
export function mergeQuitQuestions(questions: readonly QuitQuestion[]): QuitQuestion | null {
  const last = questions.at(-1);
  if (!last) return null;
  if (questions.length === 1) return last;
  return { message: questions.map((q) => q.message).join("\n"), detail: questions.map((q) => q.detail).join("\n\n"), quitLabel: last.quitLabel };
}

/** 終了が決まったときの処理を持つもの */
type ClosingCheck<Core> = QuitCheck<Core> & Required<Pick<QuitCheck<Core>, "closing">>;

/** 終了が決まったときの処理を持つものだけ（登録の順） */
export const closingChecksOf = <Core>(checks: readonly QuitCheck<Core>[]): ClosingCheck<Core>[] => checks.filter((c): c is ClosingCheck<Core> => c.closing !== undefined);

/** 終了が決まったときの処理を全部待つ（1 つが失敗しても、ほかは待つ。失敗は呼ぶ側が記録に書く） */
export const runClosing = <Core>(checks: readonly ClosingCheck<Core>[], reason: QuitReason) => Promise.allSettled(checks.map((c) => c.closing(reason)));

/** 終える前の、書きかけの確かめ */
export interface QuitLeave {
  /** 保存していない書きかけを確かめる。終えてよければ true（ほかの確かめが動いていて断られたときも false） */
  ask(): Promise<boolean>;
  /** 聞いているウィンドウを前に出す */
  front(): void;
  /** 確かめをやめる（待ってもらえない終わり方が来た） */
  cancel(): void;
  /** ask で捨てた書きかけと、止めた入力を戻す（確かめたあとで、終えるのをやめた） */
  release(): Promise<void>;
}

/** 確かめている頼み */
interface Asking<Attempt> {
  attempt: Attempt;
  stage: "dialog" | "leave" | "hold";
  /** ダイアログの答え（終了する）・頼まれた仕事が済むのを、待たずに進む */
  goOn(): void;
}

/**
 * 終了が決まるまで片付けを始めない。聞くのは終わり方が user のときだけで、ダイアログ（questions を 1 つにまとめて confirm で聞く）→ 書きかけの確かめ（leave）→
 * 頼まれた仕事が済むのを待つ（hold。終えてよければ true・開き直したので終えるのをやめるなら false）の順。
 * ダイアログの間にもう一度終了を頼まれたら「終了する」と同じに扱い（書きかけは確かめる）、書きかけを確かめている間なら聞いているウィンドウを前に出し、待っている間なら待たずに終える。
 * 待ってもらえない終わり方（Mac の終了など）が来たら、確かめをやめてその終わり方で片付ける。
 * begin は終了の頼み 1 回ごとの持ち物（終了の記録）を作る（重ねて頼まれても、確かめている頼みの持ち物のまま）。
 * confirm の signal は、答えを待たずに進むときに中断される（親のウィンドウのないダイアログは閉じられないので、あとで届く答えは見ない）
 */
export function createQuitRequest<Core, Attempt>({ begin, questions, confirm, leave, hold, close }: {
  begin(): Attempt;
  questions(core: Core, attempt: Attempt): Promise<QuitQuestion[]>;
  confirm(question: QuitQuestion, attempt: Attempt, signal: AbortSignal): Promise<boolean>;
  leave: QuitLeave;
  /** signal は、待たずに進むときに中断される */
  hold(core: Core, attempt: Attempt, signal: AbortSignal): Promise<boolean>;
  close(core: Core, attempt: Attempt, reason: QuitReason): void;
}) {
  let closing = false;
  /** 確かめている頼み（null = 確かめていない） */
  let asking: Asking<Attempt> | null = null;
  return async (core: Core, reason: QuitReason): Promise<void> => {
    if (closing) return;
    if (reason !== "user") {
      const attempt = asking ? asking.attempt : begin();
      closing = true;
      if (asking?.stage === "leave") leave.cancel();
      asking?.goOn();
      return close(core, attempt, reason);
    }
    if (asking?.stage === "leave") return leave.front();
    if (asking) return asking.goOn();
    const attempt = begin();
    const skip = new AbortController();
    const skipped = new Promise<true>((resolve) => skip.signal.addEventListener("abort", () => resolve(true)));
    const now: Asking<Attempt> = { attempt, stage: "dialog", goOn: () => skip.abort() };
    asking = now;
    try {
      const question = mergeQuitQuestions(await questions(core, attempt).catch(() => []));
      const quit = question === null || skip.signal.aborted || (await Promise.race([confirm(question, attempt, skip.signal), skipped]));
      if (closing || !quit) return;
      now.stage = "leave";
      if (!(await leave.ask()) || closing) return;
      const skipHold = new AbortController();
      now.goOn = () => skipHold.abort();
      now.stage = "hold";
      const goes = await hold(core, attempt, skipHold.signal);
      if (closing) return;
      if (!goes) return await leave.release();
      closing = true;
      close(core, attempt, "user");
    } finally {
      asking = null;
    }
  };
}
