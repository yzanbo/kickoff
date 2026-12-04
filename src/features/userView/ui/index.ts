// userView の画面の API（ほかの機能から読むもの）: タブの種類・「全」の画面の持ち主が出す説明と、部品だけが知っている中身（エディタのカーソル・ノートで選んでいる文）の置き場
export { aiHiddenNoteView, describePopout, describeTab, editorView, noteView, userViewAllViews, userViewPopouts, userViewTabs, type UserViewAllViewDescriber } from "./points";
export { registerEditorCursor, registerNoteSelection, type EditorCursor } from "./viewDetails";
