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

/**
 * 終了が決まるまで片付けを始めない。確認中にもう一度終了を頼まれたら、そのまま終える。
 * begin は終了の頼み 1 回ごとの持ち物（終了の記録）を作る。確認中にもう一度頼まれたときは、確認中の持ち物のまま片付ける。
 * 聞くのは終わり方が user のときだけ。questions が並べたものを 1 つのダイアログにまとめて confirm で聞き、close には終わり方を渡す
 * （確認中に重ねて頼まれたら、あとの頼みの終わり方。確認中に Mac の終了が来たら、Mac の終了として片付ける）
 */
export function createQuitRequest<Core, Attempt>({ begin, questions, confirm, close }: {
  begin(): Attempt;
  questions(core: Core, attempt: Attempt): Promise<QuitQuestion[]>;
  confirm(question: QuitQuestion, attempt: Attempt): Promise<boolean>;
  close(core: Core, attempt: Attempt, reason: QuitReason): void;
}) {
  let closing = false;
  /** 確認中の頼み（null = 確認していない） */
  let asking: { attempt: Attempt } | null = null;
  return async (core: Core, reason: QuitReason): Promise<void> => {
    if (closing) return;
    const attempt = asking ? asking.attempt : begin();
    const finish = (how: QuitReason) => {
      closing = true;
      close(core, attempt, how);
    };
    if (reason !== "user" || asking) return finish(reason);
    asking = { attempt };
    try {
      const question = mergeQuitQuestions(await questions(core, attempt).catch(() => []));
      if (closing) return;
      const quit = question === null || (await confirm(question, attempt));
      if (quit && !closing) finish("user");
    } finally {
      asking = null;
    }
  };
}
