// 「全」の画面の欄の計算（純粋）: 欄 1 つの共通の形と、プロジェクトの欄の作り方（全ノート・全 GitHub・全 Docker・全変更・全 DB で同じ決まり）

/** 欄 1 つの共通の形（持ち主の機能が、欄の種類・持ち主などを足す） */
export interface AllViewSectionBase {
  /** 開閉の覚えのキー（画面ごとの place の中で。プロジェクトの欄は projectFoldKey） */
  foldKey: string;
  /** 見出しの名前（欄の aria-label にも使う） */
  title: string;
  /** 覚えていないときに開いているか */
  defaultOpen: boolean;
}

/** プロジェクトの欄の開閉の覚えのキー（どの画面でも同じ形。覚える場所 place は画面ごとに分ける） */
export const projectFoldKey = (projectId: number): string => `p${projectId}`;

/** プロジェクトの欄（初めは閉じる = 開くまで読みに行かない。プロジェクトの数だけ並ぶため） */
export const projectSection = (p: { id: number; name: string }): AllViewSectionBase & { projectId: number } => ({ foldKey: projectFoldKey(p.id), projectId: p.id, title: p.name, defaultOpen: false });
