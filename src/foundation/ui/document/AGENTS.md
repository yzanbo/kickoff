# 開いて保存する文書（`src/foundation/ui/document`）

- `useDocument`（開く・保存・ほかで変わったとき。様子の決め方は純粋な `documentState.ts`）・控え `draftKeeper`・未保存の登録簿 `unsaved`・離れる前の確かめ `leaveLocal`（計画は `@shared/foundation/leave.ts`）。
- 消す・名前を変えるなどの前に、ほかのウィンドウも含めて確かめる `prepareLeave`（`discard`・`close` を呼ぶまで捨てない。`release` は必ず呼ぶ）。
- メインからの確かめの受け手 `leaveRequests`（入力を止める覆い `holdCover`。順番はメインの `src/foundation/desktop/leave`）。
- 別ウィンドウの ✕ の確かめ `useCloseCheck`・知らせ `DocumentConflictNotice`（ほかで変わった）と `DocumentGoneNotice`（なくなった。写すか捨てる）。

## 決まり
- 書きかけを持つものは、`useUnsavedEntry`（部品の外は `registerUnsaved`）で未保存の登録簿に出す。保存の順 `step`・アプリを終えるときの扱い `exit`・控えに残っているか `kept` を必ず書く。`save` が済んだら、描き直しを待たずに `dirty` が false になる（保存している間に書き足した分は、捨てずに未保存のまま残す）。
- 離れる前の確かめは「答えを全部集める → 保存 → 捨てる」の順。途中でやめたら、何も捨てない。欄やタブを絞って確かめるときは、保存・捨てるも同じ絞り込みで行う（ほかの欄で開いた同じ文書を捨てない。控えは `rekeep` で残し直す）。
- `discard` は見えている中身も保存したものに戻し、戻す関数を返す（呼ぶ側の仕事が失敗したら書きかけを戻す）。捨てた・読み直したら `rebuilt` が増えるので、編集の部品の `key` に入れる（捨てた文を ⌘Z で戻さない）。
- 控えの読み書きは `draftKeeper` だけ。同じ文書を 2 か所（ほかのウィンドウも）で開くので、消してよいのは「自分が最後に書いた・戻したもの」と同じときだけ。
- 控えを戻してほかで変わっていたら、保存の元の指紋は書き始めたときのまま持つ（いまの指紋に替えると、⌘S がほかの変更を黙って上書きする）。
