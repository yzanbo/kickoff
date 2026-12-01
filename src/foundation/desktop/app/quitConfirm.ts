// 作業中のチャットがあるときに、終了してよいかを聞くダイアログの文

/** ダイアログに名前を並べるチャットの数（超えた分は「ほか n 件」） */
const LISTED_CHATS = 5;

/** 終了してよいかを聞くダイアログの見出しと本文（作業中のチャットの名前を LISTED_CHATS 件まで並べる） */
export function quitConfirmText(chats: readonly { title: string }[]): { message: string; detail: string } {
  const names = chats.slice(0, LISTED_CHATS).map((c) => `・${c.title}`);
  const rest = chats.length - LISTED_CHATS;
  return {
    message: `作業中のチャットが ${chats.length} 件あります`,
    detail: [...names, ...(rest > 0 ? [`ほか ${rest} 件`] : []), "", "終了すると作業が止まります。次に起動したときに、続けるかを聞きます。"].join("\n"),
  };
}

/**
 * 終了が決まるまで片付けを始めない。確認中にもう一度終了を頼まれたら、そのまま終える。
 * begin は終了の頼み 1 回ごとの持ち物（終了の記録）を作る。確認中にもう一度頼まれたときは、確認中の持ち物のまま片付ける
 */
export function createQuitRequest<Core, Attempt>({ begin, running, confirm, close }: {
  begin(): Attempt;
  running(core: Core, attempt: Attempt): Promise<{ title: string }[]>;
  confirm(chats: { title: string }[], attempt: Attempt): Promise<boolean>;
  close(core: Core, attempt: Attempt): void;
}) {
  let closing = false;
  /** 確認中の頼み（null = 確認していない） */
  let asking: { attempt: Attempt } | null = null;
  return async (core: Core, skipConfirm: boolean): Promise<void> => {
    if (closing) return;
    const attempt = asking ? asking.attempt : begin();
    const finish = () => {
      closing = true;
      close(core, attempt);
    };
    if (skipConfirm || asking) return finish();
    asking = { attempt };
    try {
      const chats = await running(core, attempt).catch(() => []);
      if (closing) return;
      const quit = chats.length === 0 || (await confirm(chats, attempt));
      if (quit && !closing) finish();
    } finally {
      asking = null;
    }
  };
}
