# チャットの一覧を変えるとき

サイドバー・ボード・パネルのタブの列・状態ごとの一覧（見出しから開く一覧と ⇧⌘A）に、動きを足す・変えるときの手順。どこに何があるかと決まりは、各機能の `AGENTS.md`。触る所が変わったら、この文書も同じコミットで直す。

## 考え方

- 決めるのは純粋な関数、つなぐのは hook、描くのは部品。
- 同じ処理は、両方から読めるいちばん下の機能に 1 つだけ置く。違い（見た目・受けられるもの）は引数に出し、共通の部品の中に「ボードなら」を書かない。
- 引数を省いたら、安全な方に倒す（開く先はいつもの場所）。
- 失敗は、どこでもお知らせのダイアログで知らせる（画面に文を残さない）。まとめて変えたら、断られたものを名前と理由で知らせる（`eachChat`）。
- タスクの状態別（サイドバー）: 空の見出しは出さず、固定は見出しの中、完了・取消は初めは閉じる。下書きはつなぐタスクの状態（不明ならタスクなし）へ。見出しへ落としても状態は変えない。
- 画面の設定は、コアに保存できてから変える（`writeSettingAfter`）。保存してある値は、読めなくても捨てない（`openViewList`）。

## 変えたいことと触る所

「忘れると」は、忘れたことを何が教えるか。「教えない」とあるものは、名前で探して全部を見る。型の検査は落ちた所で止まるので、通るまで流し直す。ビューが覚える値（並び順・まとめ方・レーン・列など）を足すときは、下の「保存したビュー」も見る。

この表の名前とパスがコードから消えると、文書の検査が教える（`layout.test.ts` のようなファイル名だけのもの・`list-shared-actions` のような検査の名前・`sections` や `label` のようなありふれた語は、教えない）。触る所が増えたことも、教えない（増やした人が書き足す）。

| 変えたいこと | 触る所 | 忘れると |
|---|---|---|
| グループの見出しの操作を足す | 取り決め `@shared/groups/contract.ts`・コアのルート・`groupsApi`。動きと失敗の題は `renameGroup`・`deleteGroup` と同じ所。項目は `useGroupMenu`、つなぐのは `useGroupActions` と、パネルのまとまり `TabClusterHead` | サイドバー・ボードに直に書くと、検査 `list-shared-actions`。`TabClusterHead` は別のメニューなので、教えない |
| グループの作り方を変える | `createGroup`。これを通らない所が 1 つ: メニューの `askNewGroup`（作ったグループへ移す） | 教えない |
| 見出しの右クリックに共通の項目を足す | `BulkSeenItem`・`ProjectBulkSeenItem` を置いている所すべて（サイドバーのプロジェクトとまとまり、ボードの状態の列 `ColumnHead`・グループの列・No Chat Group の列・レーン） | 教えない |
| まとめ方を足す（サイドバー・タブの列） | 選べる値（別々に持つ。サイドバー `chatListSettings` の `sections`・`GROUPING_META`、タブの列 `tabGrouping`）・`CHAT_GROUPING_LABELS`・`chatListOptions`。新しい分け方なら `BucketBy`・`levelHead`・`draftHead`。ここから後ろは要るものだけ: 分ける元を読む `useBucketContext`、見出しの順 `compareWithin`、プロジェクトにまたがるなら `crossProject`、見出しと重なる項目を隠す `ChatRow`（`headShownField`）、タブの列 `useTabClusters`・`groupedTabField`、チャットがなくても出す `seedHeads`・`KEEP_GROUPS`、見出しから始める `newChatPlaceOf`、色 `isHuedGrouping`、タブを落として移す `ChatTabStrip`・`clusterTabDrop` | `draftHead` までは型の検査。`useBucketContext` から後ろは教えない |
| まとまりの種類を足す | `BucketKind`・`PAGE_VIEWS`・`INBOX_VIEWS`・並び `KIND_RANK`・`TAIL_RANK`・同じ種類の中の順 `compareWithin`・見出し `HeadTable`・空でも出す `KEEP_GROUPS`・見出しから始める `newChatPlaceOf`・色を付けない `PLAIN_KINDS`・初めの開閉 `opensByDefault`・No Chat Group と並べる順 `arrangeBuckets`・中の階層の分け方 `bucketLevel`・サイドバーで見出しの下に並べるか `isMainBucket` | `INBOX_VIEWS` までは型の検査。`KIND_RANK` から後ろは教えない |
| ボードのレーンを足す | `VIEW_LANES`・名前 `BOARD_LANE_LABELS`・`BOARD_LANE_SHORT_LABELS`・印 `LANE_ICONS`。新しい分け方なら、上の「まとめ方」と同じ `BucketBy` から後ろも。選べるボード `LANES_OF`・題 `LaneTitle`・色 `laneGrouping`・`boardLayout` の `sameAsColumns` と `keepEmpty`。カードを落とせるレーンなら、`boardLayout` の `groupLanes`（`taskLanes`）・つかむ側 `KanbanBoard` の `laneDrop` と `drag`・受ける側 `KanbanBody` も | 名前・印・`BucketBy` は型の検査。`LANES_OF` から後ろは教えない（`layout.test.ts` に例を足す） |
| ボードの列の分け方を足す | `VIEW_COLUMNS`・`boardLayout`。新しい分け方なら `BucketBy` から後ろ・空でも出す `keepColumns`・見出し `columnChip`・下書きを入れる列 `draftTaskPhase` も。ボタン `ColumnToggle`・`toggleColumns`・`columnsOn`・`BoardColumnsToggle` | `BucketBy` は型の検査。ほかは教えない（`layout.test.ts` に例を足す） |
| チャットの並び順を足す（サイドバー・タブの列） | `chatListSettings` の `order`・`ORDER_META`・並べ方 `chatListOptions` | `ORDER_META` は型の検査。`chatListOptions` は教えない（最近動いた順で並ぶ） |
| プロジェクトの並び順を足す | `projectsSettings` の `listOrder`・`VIEW_FIELDS` の `projectOrder`（いまは 2 択で、押すたびに切り替わるボタン。3 つ目からは、選ぶメニューの題 `menu` を `head` に、項目の文 `label` を `meta` に足す）・並べ方 `useVisibleProjects` | `projectOrder` は型の検査と `viewFields.test.ts`。`menu` と `label` は教えない（3 つ目を選べない・項目の文が空になる）。`useVisibleProjects` も教えない（手動の順で並ぶ） |
| 状態ごとの一覧のまとめ方を足す | `ACTIVE_CHATS_GROUPINGS`・`ACTIVE_CHATS_GROUPING_LABELS`・`BUCKET_BY`・見出し `ActiveChatSections`。グループ・作業場所で分けるなら、その一覧 `groupsOf`・`worktreesOf` も `activeChatsView` に受けて `bucketChats` へ渡す（呼ぶ所は `ScopeChatsPopover` と `activeChatGroups`） | 名前と `BUCKET_BY` は型の検査。見出しは教えない（見出しなしで並ぶ）。一覧の渡し忘れも教えない（グループなら、全部が No Chat Group に入る） |
| ボードの並び順を足す | `CHAT_SORT_KEYS`・`CHAT_SORT_LABELS`・`valueOf`・大きい順から始めるなら `DESC_FIRST` | 名前と `valueOf` は型の検査 |
| カードの表示項目を足す | `CARD_FIELDS`・`CARD_FIELD_LABELS`・メニューの組 `SECTIONS`・`ChatCard`・初めに隠すなら `DEFAULT_CARD_HIDDEN`・テストの `STORED_JSON`（足した項目を隠したビューを 1 つ）と `STORED_READS` | 名前は型の検査、`SECTIONS` は `cardFields.test.ts`、`STORED_JSON` は `savedViews.test.ts`。カードに出す所は教えない。保存は隠した項目だけなので、足した項目は、いまのカードにも保存したビューにも出る |
| サイドバーのビューの項目を足す | 持ち主の機能の `ui/storage.ts`・`VIEW_SETTINGS`・`VIEW_FIELDS`・`SIDEBAR_VIEW_EFFECTS`・初めのビューで決めるなら `src/features/sidebar/ui/initialViews.ts`。前に保存したビューの扱いは、下の節 | 表は型の検査。初めのビューに書かなければ、設定の初めの値で読む |
| ボードのビューの項目を足す | `BoardViewState`・`DEFAULT_BOARD_VIEW`・読み方 `parseViewState`（省ける項目なら `parseLayout` も）・比べ方 `sameViewState`（画面に出る形で比べる。画面に出ないときがある項目は、そこで外す）・初めのビュー `src/features/board/ui/initialViews.ts` | 初めの値は型の検査。読み方・ないときの値・比べ方は `savedViews.test.ts` |
| 落とし先を足す | `SidebarDropTypes`・`SIDEBAR_DROP_RULES`（ボードは `BoardDropTypes`・`BOARD_DROP_RULES`）と、受ける部品の `useTargetProps`。ボードのカードは、つかむ側 `KanbanBoard` の `drag` も。ほかのウィンドウからも受けるなら、表の `otherWindow` に、落とせなかったときの見出し `refused` を書き、動き（`TargetRun`）で、除いたものの知らせ `unseen` を出す。運んでいる間だけ出す落とし先は、受けるときだけ出す（`useChatDragging` が来た所を返す）。受け手 `useDropReceiver` は触らない | 判断の表は型の検査。部品に付ける所・つかむ側・`unseen` の出し忘れは教えない |
| 状態を足す | `AGENT_STATES`・`BoardColumn`・`agentStateOf`・`STATE_ORDER`・`STATE_STRENGTH`・`URGENCY_ORDER`・`COUNTED_COLUMNS`・見た目 `STATE_LOOKS`・`COLUMN_LOOKS`・スマホの色 `TONE_COLORS`。値を直に比べている所は、`src` と `mobile` を `needs_input`・`"unread"`・`"read"`・`"running"` で、CSS は `needs-input` で探す | 順と見た目の表は型の検査、`URGENCY_ORDER` は `urgency.test.ts`、スマホの色は `npm run mobile:typecheck`（フックは `mobile/` のファイルをコミットするときしか流さないので、手で流す）。`agentStateOf`・値を直に比べている所・CSS は教えない |
| プロジェクトの並びの決まりを変える | 先頭に出すものを足すなら `projectRank`（並べる `projectSections` と、落とす先の `projectDropPlan` が読む）と、グループがないときの見出し `pinSections`・見出しの文 `ProjectSection`・スライドの丸の間の線 `dotBreaks`。中の順を変えるなら `projectSections` | `pinSections`・`ProjectSection`・`dotBreaks` は教えない。`sidebarOrder` を読む所の並びも全部変わる（スマホ・メニューバー・録音の置き場所・ターミナル・会話の検索・プロジェクトを選ぶ一覧）。スマホの型は `npm run mobile:typecheck` を手で流す |
| 手で並べ替えられる一覧を足す | `saveChatOrder` と同じ形の保存の関数（`writeSettingAfter` を通す）。並び順を選ぶ設定のない一覧なら、失敗を知らせるだけでよい | 検査 `reorder-through-save` に足すまで、教えない |
| 一覧を出す所を足す | 分ける `bucketChats`・開閉 `useFold`・行の操作 `chatItemProps`（下書きは `itemProps`）・複数選択 `useChatSelectionState` と `SelectionBar`・右クリック `ChatMenuItems` と `useDraftMenu`・見出し `useGroupActions`・`NewChatItem`・`OpenTaskItem`・落とし先 `useDropReceiver` と `useGroupTargets`・アーカイブ済み `splitArchived`・タスクの作業の進み `ChatProgress`（`docs/task-progress.md`） | 検査 `list-shared-actions` の `files` に足すまで、教えない |

## 保存したビュー

利用者が名前を付けて保存したものなので、形を変えても読めるようにする。守りは `savedViews.test.ts`（ボード）と `viewFields.test.ts`（サイドバー）。テストに文字のまま書いた JSON とキーは書き換えず、`STORED_VALUES` の値は消さない（足すだけ）。落ちたら、読み方のほうを直す。

- **項目を足す**: 前に保存したビューには、その項目がない。`STORED_JSON` に、その項目の入ったビューを 1 つ足す。`STORED_READS` には、前からあるビューにも、ないときに読む値を書く（書くまで落ちる）。あとで初めの値を変えて、前からあるビューが落ちたら、読み方に前の値を残し、初めのビュー（両方の `initialViews.ts`）には新しい値を書く。
  - ボード: ないときの値を `parseViewState` に書く（`DEFAULT_BOARD_VIEW` と同じ値。ボードの種類で違うなら、`parseViewState` と `parseSavedViews` に種類を渡す）。書かないと、保存したビューが全部、画面から消え、いまの見え方も初めに戻る。知らない値のときは、初めの値にせず、ほかの項目と同じく `undefined` を返す（初めの値にすると、値の名前を変えたときに、読み替えの書き忘れに気づけない）。
  - サイドバー（新しく作った設定）: 設定の初めの値で読むので、ほかに何もしなくてよい。
  - サイドバー（前からある設定）: 初めの値で読むと、前のビューを選んだだけで、利用者が変えた設定が初めに戻る。`parseSidebarViewState` で、ない項目をキーごと入れない（`undefined` を入れると、当てたときにオフを書き込む）。`sameSidebarViewState` と `describeSidebarView` で、ないときを扱う（ボードの `cardHidden` は、比べるときは初めの表示項目とみなす）。
  - どちらも、ないときの読み方をテストの表 `WHEN_MISSING` に書く（書くまで型の検査で止まる）。表にない読み方（あとで変えた初めの値と違う値で埋めるなど）は、表の選べる値に足す。
- **選べる値を足す**: `STORED_VALUES` にも足す。
- **項目や選べる値の名前を変える**: 前の名前からの読み替えを、読み方に書く。テストは、`STORED_READS` を新しい名前に直す。`STORED_VALUES` は、項目の名前なら直し、値の名前なら新しい名前を足す（前の値は残す）。サイドバーの選択肢は、設定の `choice` の `renamed` に前の値を書けば、設定もビューも読み替わる。ほかのテストの見本に使っている名前も直す。
- **項目や選べる値を消す**: 消した名前を、別の意味で使い回さない。
  - ビューの項目とカードの表示項目は、読み替えが要らない（知らない名前は読まない）。`STORED_READS` と `STORED_VALUES` からも、その項目を消す。
  - 選べる値は、残す値への読み替えを読み方に書き（書かないと、その値で保存したビューが画面から消える）、`STORED_READS` にその値があれば、残す値に直す（「初めの値と違う 〇〇 がない」で落ちたら、初めの値と違うビューを `STORED_JSON` と `STORED_READS` に 1 つ足す）。
- **宣言の名前や持ち主を変える**: 保存のキーが変わり、前の値は起動したときに消える。`storedAs` で前のキーを残す。
- 外側の形（`id`・`name`・`state`）は変えない。合わないものは、読む前に `src/foundation/ui/storage/namedViews.ts` が捨てる。
- 読めないビューは、画面に出ないだけで保存に残る。読み方を直せば戻る。

## 確かめ方

一覧の動きを変えたら、通しの確かめを流す（流し方は `docs/features.md`。フックでは流れない）。

- 並べ替え・行: `sidebar-drag`・`sidebar-row-order`・`sidebar-child-row-drop`・`board-card-order`・`group-reorder`・`project-reorder-pins`
- 落とし先と印: `sidebar-drop-marks`・`sidebar-drop-one-of-two`・`board-drop-one-of-two`・`sidebar-to-board-drop`・`drop-marks-move`・`sidebar-archived-child-drop`・`tab-drop-clusters`・`other-window-drop`・`drag-source-moves`
- 選択の欄・Esc・見え方・絞り込み・新しいチャット・ペイン・失敗のお知らせ: `selection-bar`・`esc-one-at-a-time`・`sidebar-view-settings`・`board-view`・`board-own-filters`・`new-chat-place`・`pane-split`・`group-failure-notice`
