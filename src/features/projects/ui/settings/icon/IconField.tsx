import "./IconField.css";
import { useState } from "react";
import { ICON_TEXT_MAX_WIDTH, PROJECT_ICON_KIND_LABELS, clampIconText, iconTextWidth, isIconText, type ProjectIconKind } from "@shared/projects/icon";
import type { Project, ProjectPatch } from "@shared/projects/types";
import { errorMessage } from "@shared/foundation/errors";
import { matchKeyOf } from "@/foundation/ui/commands";
import { alert } from "@/foundation/ui/kit/ask";
import { Field } from "@/foundation/ui/kit/Field";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { cx } from "@/foundation/ui/lib/cx";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { hueStyle } from "@/features/projects/ui/projectColor";
import { useIconImageUrl } from "@/features/projects/ui/projectIcon";
import { iconFaceOf, type ProjectIconFace } from "@/features/projects/ui/projectIconModel";
import { ProjectIconView } from "@/features/projects/ui/ProjectIconView";
import { iconFileOf, useIconImage } from "./useIconImage";
import { PROJECT_ICON_ITEM_NAME } from "@shared/projects/settingsNames";

/** 欄の選択肢（initial = 頭文字。種類が null） */
type IconChoice = ProjectIconKind | "initial";
const ICON_CHOICES = ["initial", "text", "image"] as const satisfies readonly IconChoice[];

/** 見え方の大きさ（横スライドの丸・見出し・バッジやメニュー） */
const PREVIEW_SIZES = ["lg", "md", "sm"] as const;

/** 印の見え方（大きさごと。中身は選んでいる種類と書きかけの文字で決める） */
function IconPreviews({ face, hue }: { face: ProjectIconFace; hue: number }) {
  return (
    <>
      {PREVIEW_SIZES.map((size) => (
        <span key={size} className={cx("project-mark", "icon-preview", size, face.kind === "image" && "image")} style={hueStyle(hue)}>
          <ProjectIconView face={face} />
        </span>
      ))}
    </>
  );
}

/**
 * 基本情報の「アイコン」（頭文字・文字・画像を選ぶ。右に 28・20・16px の見え方）。切り替えても、もう一方の文字・画像は消さない。
 * 文字・画像がまだない種類を選んだ間は頭文字を出す（コアはない文字・画像の種類を断るので、種類は null にしておく）。
 * 画像は「画像を選ぶ…」・見え方へのドラッグ・⌘V で入れ、切り抜きのダイアログで範囲を選ぶ
 */
export function IconField({ project }: { project: Project }) {
  // 選んだ種類（コアの値が知らせで届くまでの間と、文字・画像がまだない種類を選んだ間は、こちらを出す）
  const [picked, setPicked] = useState<IconChoice | null>(null);
  const selected = picked ?? project.icon_kind ?? "initial";
  const [draft, setDraft] = useState(project.icon_text ?? "");
  const image = useIconImage(project);
  const imageUrl = useIconImageUrl(project.id, project.icon_image_at);
  const save = (patch: ProjectPatch) => void projectsApi.updateProject(project.id, patch).catch((e: unknown) => alert("アイコンを変えられませんでした", errorMessage(e)));
  // 種類を変える（文字・画像がまだなければ頭文字にしておく）
  const setKind = (kind: ProjectIconKind | null) => {
    if (project.icon_kind !== kind) save({ icon_kind: kind });
  };
  const choose = (choice: IconChoice) => {
    setPicked(choice);
    if (choice === "text") setKind(project.icon_text === null ? null : "text");
    else if (choice === "image") setKind(project.icon_image_at === null ? null : "image");
    else setKind(null);
  };
  // 文字を確かめる（空にしたら頭文字に戻して文字も消す）
  const commitText = () => {
    const text = draft.trim();
    if (text === "") {
      if (project.icon_kind !== null || project.icon_text !== null) save({ icon_kind: null, icon_text: null });
    } else if (isIconText(text) && (text !== project.icon_text || project.icon_kind !== "text")) {
      save({ icon_kind: "text", icon_text: text });
    }
  };
  // 落とした・貼り付けた画像で切り抜きのダイアログを開く（なければ何もしない = ほかの受け手に任せる）
  const takeImage = (e: { preventDefault: () => void }, data: DataTransfer | null) => {
    const file = iconFileOf(data);
    if (!file) return;
    e.preventDefault();
    setPicked("image");
    image.take(file);
  };
  const face = iconFaceOf(
    { name: project.name, icon_kind: selected === "initial" ? null : selected, icon_text: isIconText(draft.trim()) ? draft.trim() : null },
    imageUrl,
  );
  const hasImage = project.icon_image_at !== null;

  return (
    <Field as="div" label={PROJECT_ICON_ITEM_NAME.label} help="名前の前の印と、横に並ぶ丸に出します。名前が「…」で切れるところでは、名前に幅を回すために印を隠します。">
      <div
        className="icon-field"
        onPaste={(e) => takeImage(e, e.clipboardData)}
      >
        <Segmented<IconChoice>
          label="アイコンの種類"
          size="sm"
          value={selected}
          onChange={choose}
          options={ICON_CHOICES.map((c) => ({ value: c, label: PROJECT_ICON_KIND_LABELS[c] }))}
        />
        <div
          className="icon-previews"
          aria-label="アイコンの見え方（画像をここに落とすと使えます）"
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(e) => takeImage(e, e.dataTransfer)}
        >
          <IconPreviews face={face} hue={project.hue} />
        </div>
      </div>
      {selected === "text" && (
        <div className="input-row icon-text-row">
          <input
            type="text"
            className="icon-text-input"
            aria-label="アイコンの文字"
            value={draft}
            placeholder={face.kind === "letters" ? face.text : ""}
            // 変換中は切らない（変換を確かめてから上限で切る）
            onChange={(e) => setDraft((e.nativeEvent as InputEvent).isComposing ? e.target.value : clampIconText(e.target.value))}
            onCompositionEnd={(e) => setDraft(clampIconText(e.currentTarget.value))}
            onBlur={commitText}
            // 決めるキー（ほかの 1 行の決める欄と同じ fieldKeys.commit。ピントを外しても決める）。変換を確定するキーでは決めない
            onKeyDown={(e) => {
              if (!matchKeyOf(e, fieldKeys.commit)) return;
              e.preventDefault();
              commitText();
            }}
          />
          <span className="muted icon-text-left">
            全角 1 文字か半角 2 文字まで（あと半角 {Math.max(0, ICON_TEXT_MAX_WIDTH - iconTextWidth(draft))} 文字分）
          </span>
        </div>
      )}
      {selected === "image" && (
        <div className="input-row icon-image-row">
          <button type="button" className="btn" onClick={image.pick}>
            {hasImage ? "別の画像を選ぶ…" : "画像を選ぶ…"}
          </button>
          {hasImage && (
            <>
              <button type="button" className="btn" onClick={() => void image.recrop()}>
                範囲を選び直す…
              </button>
              <button type="button" className="btn" onClick={() => void image.remove()}>
                画像を外す
              </button>
            </>
          )}
          {!hasImage && <span className="muted">PNG・JPEG・WebP・GIF・SVG。見え方に落とす・⌘V でも入れられます</span>}
        </div>
      )}
      {image.elements}
    </Field>
  );
}
