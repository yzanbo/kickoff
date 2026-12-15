// チャットの表示選択（中央のチャット・右の欄の子チャット）を 1 回ずつ組み立てる純粋な状態遷移モデル。
// 親を開いてから右の欄に子チャットを開く操作では親の移動を 1 回の子の選択にまとめ、
// 同じチャットの中を押しただけ・裏で閉じている欄の変化・起動直後の初期表示では発火しない

/** 表示選択されたチャット（ツールパネルのタスク詳細が追従する対象） */
export interface ChatDisplaySelection {
  /** 選択の通し番号（1 から増える。新しい選択かを厳密に見分ける） */
  seq: number;
  chatId: number;
  projectId: number;
  /** どの欄の表示選択か（main = 中央のチャット / side = 右の欄の子チャット） */
  source: "main" | "side";
}

/** 選択対象のチャット（ID とプロジェクト） */
export interface ChatRef {
  chatId: number;
  projectId: number;
}

/** 親を開いて右の欄に子チャットを表示する途中の予約 */
export interface PendingSideChild extends ChatRef {
  rootId: number;
}

export type SelectionChange =
  | { changed: false }
  | { changed: true; selection: ChatDisplaySelection | null };

const NO_CHANGE: SelectionChange = { changed: false };

/** チャットの表示選択を追う状態機械を作る（メインのウィンドウで 1 つ。テストは直接呼ぶ） */
export function createChatSelectionTracker() {
  let seq = 0;
  let prevMainChatId: number | null = null;
  let lastSelected: ChatDisplaySelection | null = null;
  let pendingSideChild: PendingSideChild | null = null;
  const prevSideChildren = new Map<number, ChatRef | null>();

  const effectiveSelectedChatId = (): number | null => lastSelected?.chatId ?? prevMainChatId;

  const emit = (chatId: number, projectId: number, source: "main" | "side"): SelectionChange => {
    const selection: ChatDisplaySelection = { seq: ++seq, chatId, projectId, source };
    lastSelected = selection;
    return { changed: true, selection };
  };

  const clear = (): SelectionChange => {
    if (lastSelected === null) return NO_CHANGE;
    lastSelected = null;
    return { changed: true, selection: null };
  };

  return {
    /** 起動直後の状態を覚える（リロード直後に過去の表示で切り替えないため、選択は発火しない） */
    init(mainChatId: number | null, sideChildren: ReadonlyMap<number, ChatRef | null>): void {
      prevMainChatId = mainChatId;
      lastSelected = null;
      pendingSideChild = null;
      prevSideChildren.clear();
      for (const [rootId, child] of sideChildren) prevSideChildren.set(rootId, child);
    },

    /** 親を開いてから右の欄に子チャットを開く操作の予約を入れる */
    markPendingSideChild(pending: PendingSideChild): void {
      pendingSideChild = pending;
    },

    /**
     * 中央の画面のチャットが変わった（route は chat ならそのチャット、ボードなどチャット以外なら null）。
     * activeSideChildOfRoot は新しく開いた親の右の欄のいまの子チャット（昔開いたままの子タブで誤発火しないよう同期する）
     */
    onRoute(route: ChatRef | null, activeSideChildOfRoot: ChatRef | null = null): SelectionChange {
      const nextMainId = route?.chatId ?? null;
      if (nextMainId === prevMainChatId) return NO_CHANGE;
      prevMainChatId = nextMainId;
      if (route === null) {
        pendingSideChild = null;
        return clear();
      }
      prevSideChildren.set(route.chatId, activeSideChildOfRoot);
      if (pendingSideChild?.rootId === route.chatId) {
        const pending = pendingSideChild;
        pendingSideChild = null;
        return emit(pending.chatId, pending.projectId, "side");
      }
      pendingSideChild = null;
      return emit(route.chatId, route.projectId, "main");
    },

    /** 同じ URL のチャットを開き直した（reopened。直前の選択が右の欄の子チャットだったときに親へ戻す・URL が同じ親への子チャット予約を消費する） */
    onReopen(route: ChatRef): SelectionChange {
      if (pendingSideChild?.rootId === route.chatId) {
        const pending = pendingSideChild;
        pendingSideChild = null;
        // 直後に openTab から同期的に届く onSidePanelChange で二重発火しないよう、先に右の欄の状態を同期する
        prevSideChildren.set(route.chatId, { chatId: pending.chatId, projectId: pending.projectId });
        return emit(pending.chatId, pending.projectId, "side");
      }
      if (effectiveSelectedChatId() === route.chatId) return NO_CHANGE;
      return emit(route.chatId, route.projectId, "main");
    },

    /**
     * 親チャット rootId の右の欄で表示中の子チャットタブが変わった。
     * rootVisible: その親チャットが画面に見えているか（裏のタブのパネル変化は無視する）
     */
    onSidePanelChange(rootId: number, activeChild: ChatRef | null, rootVisible: boolean): SelectionChange {
      const prev = prevSideChildren.get(rootId) ?? null;
      if ((prev?.chatId ?? null) === (activeChild?.chatId ?? null)) return NO_CHANGE;
      prevSideChildren.set(rootId, activeChild);
      // 親をこれから中央へ開く途中なら、ルート移動の着地（onRoute / onReopen）で 1 回だけ発火させる
      if (pendingSideChild?.rootId === rootId) return NO_CHANGE;
      if (!rootVisible) return NO_CHANGE;
      if (activeChild !== null) return emit(activeChild.chatId, activeChild.projectId, "side");
      // 右の欄で表示中だった子チャットが閉じた・別タブへ移ったときは、その子チャットの選択だけを取り消す
      if (lastSelected?.source === "side" && lastSelected.chatId === prev?.chatId) return clear();
      return NO_CHANGE;
    },

    /** 親チャットがすでに表示中で、右の欄でもその子チャットがすでに表にあったときに、改めて子チャットを開く操作を受けた */
    onSideChildOpenedWhileShown(rootId: number, child: ChatRef): SelectionChange {
      prevSideChildren.set(rootId, child);
      if (effectiveSelectedChatId() === child.chatId) return NO_CHANGE;
      return emit(child.chatId, child.projectId, "side");
    },

    /** いまの最後の選択（テスト・確認用） */
    current(): ChatDisplaySelection | null {
      return lastSelected;
    },
  };
}
