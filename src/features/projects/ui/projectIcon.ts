import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { projectIconsApi } from "./api/projectIcons";
import { iconFaceOf, type ProjectIconFace } from "./projectIconModel";
import { useProjectsValue } from "./stores/projects";

/** 画像の覚えのキー（プロジェクトの ID と保存した時刻。画像を変えると時刻が変わり、別の画像として読み直す） */
type IconKey = `${number}:${string}`;
const keyOf = (id: number, at: string): IconKey => `${id}:${at}`;

/** 画像の blob の URL（キーごとに 1 回だけ読む。同じ画像を出す印・丸はすべてこれを使う） */
const iconImages = createKeyedStore<IconKey, string>({
  load: async (key) => {
    const colon = key.indexOf(":");
    const { blob } = await projectIconsApi("GET /api/projects/:projectId/icon-image", {
      params: { projectId: Number(key.slice(0, colon)) },
      query: { v: key.slice(colon + 1) },
    });
    return URL.createObjectURL(blob);
  },
});

/** 一覧の行のアイコンの項目（中身が同じなら同じ参照を返すよう、項目ごとに読む） */
function useIconFields(id: number) {
  const kind = useProjectsValue((list) => list.find((p) => p.id === id)?.icon_kind ?? null);
  const text = useProjectsValue((list) => list.find((p) => p.id === id)?.icon_text ?? null);
  const at = useProjectsValue((list) => list.find((p) => p.id === id)?.icon_image_at ?? null);
  return { kind, text, at };
}

/** 保存した画像の URL（at は保存した時刻。null・読めるまでは null） */
export function useIconImageUrl(id: number, at: string | null): string | null {
  return useKeyedStore(iconImages, at === null ? undefined : keyOf(id, at)).data ?? null;
}

/** プロジェクトの印の中身（一覧に届いた最新のアイコン。name は一覧がまだ届いていないときの頭文字にも使う） */
export function useProjectIconFace(project: { id: number; name: string }): ProjectIconFace {
  const { kind, text, at } = useIconFields(project.id);
  const image = useIconImageUrl(project.id, kind === "image" ? at : null);
  return iconFaceOf({ name: project.name, icon_kind: kind, icon_text: text }, image);
}
