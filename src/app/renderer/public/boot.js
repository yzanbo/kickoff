// 起動直後に、保存したテーマとサイドバーの形を <html> に出す（入口の JS と CSS を読む前に、いつもの地の色と骨組みで描くため。
// 骨組みの CSS は index.html の <style>）。CSP がインラインのスクリプトを止めるので外のファイルにする。
// 値の読み方は保存の宣言（@/foundation/ui/storage/storage.ts の theme・statusBarMode、@/features/sidebar/ui/storage.ts の open・width）と theme/theme.ts・useSidebar.ts と同じ
// （変えたら両方直す。src/app/renderer/bootScript.test.ts で確かめる）。ブラウザで開いた画面でも動く（window.kickoff を使わない）
(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem("kickoff:shell:theme");
    var dark = theme === "light" ? false : theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : true;
    root.setAttribute("data-theme", dark ? "dark" : "light");
    // 別ウィンドウは地の色だけ（中身の形が種類ごとに違う）。サイドバーを閉じていても地の色だけ（タイトルバーは本物でも地と同じ色なので描かない）
    var popout = location.hash.indexOf("#/popout/") === 0;
    var sidebarOpen = localStorage.getItem("kickoff:sidebar:open") !== "0";
    root.setAttribute("data-boot-shell", popout ? "plain" : sidebarOpen ? "sidebar" : "main");
    // 保存した幅を、画面と同じ 200〜480 に丸める（範囲の外の値で、骨組みと本物の幅がずれないように。未保存・壊れた値は既定の 294）
    var width = Math.round(Math.min(480, Math.max(200, Number(localStorage.getItem("kickoff:sidebar:width")) || 294)));
    root.style.setProperty("--boot-sidebar-w", width + "px");
    // ステータスバーの出し方（shell/statusBarMode.ts。知らない値は既定の show）。show のときだけ骨組みにステータスバーを描く
    var statusBarMode = localStorage.getItem("kickoff:shell:footer-mode");
    root.setAttribute("data-boot-status-bar", statusBarMode === "hover" || statusBarMode === "hide" ? statusBarMode : "show");
  } catch (e) {
    // localStorage が読めなければ、既定（ダーク・サイドバーあり・294px）の骨組みのまま
  }
})();
