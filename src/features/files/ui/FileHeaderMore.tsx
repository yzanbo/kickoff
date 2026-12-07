import { ArrowDown, ArrowUp, Ellipsis, ExternalLink, Pencil, Save, WrapText } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage as uiStorage } from "@/foundation/ui/hooks/storage";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import type { FileHeaderProps } from "./FileHeader";
import { previewToggleParts } from "./FileViewButtons";
import { filesKeys } from "./keys";

/**
 * 狭くて見出しに入らない操作の「…」のメニュー（FileHeader が詰めた段で出す）。VS Code で開く・折り返し・差分の前後と表示のしかたを入れ、
 * all（いちばん詰めた段）ならプレビューの切り替え・図の編集・保存も入れる。見出しのボタンと同じ名前・同じキーにする
 */
export function FileHeaderMore({ absolutePath, line, wrap, preview, drawioEdit, onTogglePreview, goToDiff, save, all }: FileHeaderProps & { all: boolean }) {
  const menu = useContextMenu({ align: "end" });
  const [layout, setLayout] = useSetting(uiStorage.settings.diffLayout);
  const toggle = all && preview.kind !== null && preview.kind !== "raster" ? previewToggleParts(preview.kind, preview.showCode) : null;
  const ToggleIcon = toggle?.icon;
  const primary = Boolean(toggle || (all && (drawioEdit || save)));
  const secondary = canOpenExternal() || wrap.shown || goToDiff !== null;
  return (
    <>
      <IconButton icon={Ellipsis} iconSize={14} className="file-head-more" label="ほかの操作" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={(e) => menu.toggle(e)} />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="ファイルの操作" ignore=".file-head-more" onClose={menu.close}>
          {toggle && ToggleIcon && (
            <MenuItem title={toggle.title} onSelect={onTogglePreview}>
              <ToggleIcon size={14} aria-hidden /> {toggle.label}
            </MenuItem>
          )}
          {all && drawioEdit && (
            <MenuItem checked={drawioEdit.editing} onSelect={() => drawioEdit.set(!drawioEdit.editing)}>
              <Pencil size={14} aria-hidden /> 図を編集
            </MenuItem>
          )}
          {all && save && (
            <MenuItem command={documentKeys.save} disabled={!save.dirty || save.busy} onSelect={save.run}>
              <Save size={14} aria-hidden /> {save.busy ? "保存中…" : "保存"}
            </MenuItem>
          )}
          {primary && secondary && <div className="menu-separator" role="separator" />}
          {canOpenExternal() && (
            <MenuItem title="VS Code でこのファイルを開く" onSelect={() => void openExternal({ kind: "vscode", path: absolutePath, line })}>
              <ExternalLink size={14} aria-hidden /> VS Code で開く
            </MenuItem>
          )}
          {wrap.shown && (
            <MenuItem checked={wrap.on} command={filesKeys.toggleWrap} onSelect={() => wrap.set(!wrap.on)}>
              <WrapText size={14} aria-hidden /> 折り返す
            </MenuItem>
          )}
          {goToDiff && (
            <>
              <div className="menu-separator" role="separator" />
              <MenuItem onSelect={() => goToDiff.current?.("previous")}>
                <ArrowUp size={14} aria-hidden /> 前の変更へ
              </MenuItem>
              <MenuItem onSelect={() => goToDiff.current?.("next")}>
                <ArrowDown size={14} aria-hidden /> 次の変更へ
              </MenuItem>
              <div className="menu-separator" role="separator" />
              <MenuItem checked={layout === "split"} radio onSelect={() => setLayout("split")}>
                並べて表示
              </MenuItem>
              <MenuItem checked={layout === "unified"} radio onSelect={() => setLayout("unified")}>
                まとめて表示
              </MenuItem>
            </>
          )}
        </PopupMenu>
      )}
    </>
  );
}
