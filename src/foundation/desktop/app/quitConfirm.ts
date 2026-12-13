// 終了してよいかを聞くダイアログの文と、聞く流れ（作業中のチャットと、機能が登録した「終える前に聞くもの」）

/** ダイアログに名前を並べるチャットの数（超えた分は「ほか n 件」） */
const LISTED_CHATS = 5;

/** 終了してよいかを聞くダイアログ 1 つ分 */
export interface QuitQuestion {
  message: string;
  detail: string;
  /** 終える側のボタンの文（もう一方は「やめる」） */
  quitLabel: string;
  /** 了承して終えるとき、片付け（子の Electron・コアを止める）の前に待つ処理（会議の録音を止めて保存するなど） */
  beforeClose?(): Promise<void>;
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

/** 了承して終えるときに待つ処理を全部待つ（1 つが失敗しても、ほかは待つ。失敗は呼ぶ側が記録に書く） */
export const runBeforeClose = (questions: readonly QuitQuestion[]) => Promise.allSettled(questions.flatMap((q) => (q.beforeClose ? [q.beforeClose()] : [])));

/**
 * 終了が決まるまで片付けを始めない。確認中にもう一度終了を頼まれたら、そのまま終える。
 * begin は終了の頼み 1 回ごとの持ち物（終了の記録）を作る。確認中にもう一度頼まれたときは、確認中の持ち物のまま片付ける。
 * 聞くものは questions が並べ、confirm が 1 つずつ聞く（どれかで「やめる」なら終えない）。close には聞いたもの（了承した・確認中に重ねて頼まれた）を渡し、
 * 片付けの前に beforeClose を待たせる。聞かずに終えるとき（Mac の終了・シグナル）は空
 */
export function createQuitRequest<Core, Attempt>({ begin, questions, confirm, close }: {
  begin(): Attempt;
  questions(core: Core, attempt: Attempt): Promise<QuitQuestion[]>;
  confirm(questions: QuitQuestion[], attempt: Attempt): Promise<boolean>;
  close(core: Core, attempt: Attempt, asked: QuitQuestion[]): void;
}) {
  let closing = false;
  /** 確認中の頼み（null = 確認していない）。asked は集め終えた聞くもの */
  let asking: { attempt: Attempt; asked: QuitQuestion[] } | null = null;
  return async (core: Core, skipConfirm: boolean): Promise<void> => {
    if (closing) return;
    const attempt = asking ? asking.attempt : begin();
    const finish = (asked: QuitQuestion[]) => {
      closing = true;
      close(core, attempt, asked);
    };
    if (skipConfirm) return finish([]);
    if (asking) return finish(asking.asked);
    const current: { attempt: Attempt; asked: QuitQuestion[] } = { attempt, asked: [] };
    asking = current;
    try {
      current.asked = await questions(core, attempt).catch(() => []);
      if (closing) return;
      const quit = current.asked.length === 0 || (await confirm(current.asked, attempt));
      if (quit && !closing) finish(current.asked);
    } finally {
      asking = null;
    }
  };
}
