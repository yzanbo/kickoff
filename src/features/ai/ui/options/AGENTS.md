# チャットの選択（`features/ai/ui/options`）

チャット欄のモデル・推論の深さ・権限モード・ファストモード・ultracode と規模。型は `@shared/settings/types`、決まりは `@shared/ai/chatOptions.ts`・`models.ts`・`ultracode.ts`（コアと共通）と `chatOptionsRules.ts`（画面だけ）。

## 決まり
- 選択の項目を足すときは、`chatOptionsOf`（チャットの行から取り出す）・`pickRunOptions`（送る値）・`sameChatOptions`（ほかの画面の変更に追従する）・`chat/core/routes/schemas.ts`・`db/chats.ts` の INSERT も直す（どれも型では見つからない）。
- `useChatOptions` は `nextChatOptions` で、AI か作業ごとの項目（自動圧縮の上限のほか）が変わったときだけ、受け取った値をモデルに合わせて 1 回で同期する。
- ファストモードは `providerCan(provider, "fast_mode")` とモデルの対応（`fastSupportOf`・`fitChatOptions`）で決め、見せて送る値は `effectiveFastMode`（取得中・不明はオフ）。
- ultracode と規模はチャットだけが持ち（`ChatOnlyOptions`）、アプリとプロジェクトの既定（`ChatDefaults`）に置かない。新しいチャット・子チャット・AI の切り替えはオフから始め、分岐だけが写す。
- ultracode を使えるかは `ultracodeSupportOf`（推論の深さ xhigh を持つモデル）。対応しないモデルに替えても選んだ値は残し、効かせるかは `effectiveUltracode` で決める（ファストモードと違い、不明なら効かせる）。
- 対応するモデルでも、Claude Code の設定でワークフローを切っていれば使えない。`GET /api/projects/:id/ultracode` が Claude Code に聞くが、一瞬起こすので、欄を開いたときだけ頼む（`UltracodeOption` が出ている間だけ）。コアが覚えるのは使えるときの答えだけ（設定を直したら、開き直せばオンにできる）。
- 切り替えと規模の欄は `UltracodeOption` 1 つを、チャット欄（`look="menu"`）とタスクの欄（`look="field"`）で使う。出し方と文は `ultracodeModel.ts`。
