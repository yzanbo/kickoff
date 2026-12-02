// チャットの中のファイルを押したときに開く場所（右の欄・別ウィンドウ・ファイルの画面）を決める

/** 開く場所（side: チャットの画面の右の欄 / window: そのファイルだけの別ウィンドウ / sidebar: 右サイドバーのファイル） */
export type FileLinkPlace = "side" | "window" | "sidebar";

/** 開く場所を決める材料（side: 右の欄を置けるか / sidebarFiles: そのプロジェクトで右サイドバーのファイルに開けるか = リンクの openInEditor が null でない。共通にはない） */
interface FileLinkCan {
  side: boolean;
  sidebarFiles: boolean;
}

/** 右の欄を置ければ右の欄。置けなければ、ファイルのタブがあればファイルのタブ、なければ（共通のチャット）別ウィンドウ */
export function fileLinkPlaceOf({ side, sidebarFiles }: FileLinkCan): FileLinkPlace {
  if (side) return "side";
  return sidebarFiles ? "sidebar" : "window";
}

/**
 * 右クリックのメニューに出す開き方の項目（並びのとおり）。押したときの開き方を出し、ファイルのタブがあればファイルの画面も足す
 * （共通のチャットはファイルの画面がないので、右の欄を置けなければ「別ウィンドウで開く」だけ）
 */
export function fileMenuPlaces({ side, sidebarFiles }: FileLinkCan): FileLinkPlace[] {
  const click = fileLinkPlaceOf({ side, sidebarFiles });
  if (!sidebarFiles) return [click];
  return click === "side" ? ["side", "sidebar"] : ["sidebar"];
}
