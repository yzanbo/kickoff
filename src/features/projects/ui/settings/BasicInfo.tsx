import "./BasicInfo.css";
import type { CSSProperties } from "react";
import { PROJECT_HUES } from "@shared/foundation/hues";
import type { Project } from "@shared/projects/types";
import { alert } from "@/foundation/ui/kit/ask";
import { errorMessage } from "@shared/foundation/errors";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { CommitInput } from "@/foundation/ui/kit/CommitInput";
import { storage } from "@/features/projects/ui/storage";
import { Field } from "@/foundation/ui/kit/Field";
import { changeProjectFolder } from "@/features/projects/ui/changeProjectFolder";
import { GIT_FEATURES, startProjectGit } from "@/features/projects/ui/GitInitNotice";
import { useProjectGitState } from "@/features/projects/ui/projectGit";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { SettingsItems, SettingsMark } from "@/features/settings/ui";
import { FolderOverlapNotice } from "@/features/projects/ui/OverlapNotice";
import { TagEditor } from "./TagEditor";
import { IconField } from "./icon/IconField";
import { useEditedProject } from "./editedProject";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { isCommonProject } from "@shared/projects/kinds";
import {
  PROJECT_COLOR_ITEM_NAME,
  PROJECT_DESCRIPTION_ITEM_NAME,
  PROJECT_FOLDER_ITEM_NAME,
  PROJECT_ICON_ITEM_NAME,
  PROJECT_NAME_ITEM_NAME,
  PROJECT_TAGS_ITEM_NAME,
} from "@shared/projects/settingsNames";

/**
 * 基本情報（名前と概要・フォルダ・ほかの機能が足す欄（ノートのフォルダ）・アイコン・色・タグ）。名前と概要は欄の外を押す・Enter で保存する。
 * 共通は概要だけ（名前・アイコン・色・タグ・フォルダはコアが決めるので変えられない。作業フォルダは利用者に見せない）
 */
export function BasicInfo() {
  const project = useEditedProject();
  const save = (patch: { name: string } | { description: string }) =>
    void projectsApi.updateProject(project.id, patch).catch((e: unknown) => alert("基本情報を保存できませんでした", errorMessage(e)));
  if (isCommonProject(project)) {
    return (
      <section className="section">
        <h2>基本情報</h2>
        <div className="form">
          <SettingsMark id={PROJECT_DESCRIPTION_ITEM_NAME.id}>
            <Field label={PROJECT_DESCRIPTION_ITEM_NAME.label} help="共通のチャットで、AI にいつも守ってほしいこととして渡します。">
              <CommitInput multiline className="project-description" rows={2} value={project.description ?? ""} draft={storage.settings.descriptionDraft(project.id)} onCommit={(description) => save({ description })} />
            </Field>
          </SettingsMark>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <h2>基本情報</h2>
      <div className="form">
        {/* プロジェクト名と概要は、基本情報のいちばん上に置く */}
        <SettingsMark id={PROJECT_NAME_ITEM_NAME.id}>
          <Field label={PROJECT_NAME_ITEM_NAME.label}>
            <CommitInput type="text" value={project.name} maxLength={100} required onCommit={(name) => save({ name })} />
          </Field>
        </SettingsMark>
        {/* 概要の欄は、空なら 2 行の高さで、書いた分だけ伸ばす（field-sizing）。ないは null（空で保存するとコアが null にそろえる） */}
        <SettingsMark id={PROJECT_DESCRIPTION_ITEM_NAME.id}>
          <Field label={PROJECT_DESCRIPTION_ITEM_NAME.label} help="このプロジェクトのチャットで、AI にプロジェクトの説明として渡します。">
            <CommitInput multiline className="project-description" rows={2} value={project.description ?? ""} draft={storage.settings.descriptionDraft(project.id)} onCommit={(description) => save({ description })} />
          </Field>
        </SettingsMark>
        <SettingsMark id={PROJECT_FOLDER_ITEM_NAME.id}>
          <FolderRow project={project} />
        </SettingsMark>
        <SettingsItems scope="project" section="basic" projectId={project.id} />
        <SettingsMark id={PROJECT_ICON_ITEM_NAME.id}>
          <IconField project={project} />
        </SettingsMark>
        <SettingsMark id={PROJECT_COLOR_ITEM_NAME.id}>
          <ColorField project={project} />
        </SettingsMark>
        <SettingsMark id={PROJECT_TAGS_ITEM_NAME.id}>
          <TagEditor project={project} />
        </SettingsMark>
      </div>
    </section>
  );
}

/** プロジェクトの色（サイドバー・見出し・カンバンで使う）。一覧から選ぶと、すぐ変わる */
function ColorField({ project }: { project: Project }) {
  const choose = (hue: number) => void projectsApi.updateProject(project.id, { hue }).catch((e: unknown) => alert("色を変えられませんでした", errorMessage(e)));
  return (
    <Field label={PROJECT_COLOR_ITEM_NAME.label} help="サイドバー・見出し・全プロジェクトのカンバンで、このプロジェクトを見分ける色です。作ったときに、ほかと被らない色を選んでいます。">
      <div className="color-swatches" role="radiogroup" aria-label="プロジェクトの色">
        {PROJECT_HUES.map((hue) => (
          <button
            key={hue}
            type="button"
            role="radio"
            aria-checked={project.hue === hue}
            aria-label={`色 ${hue}°`}
            className="color-swatch"
            style={{ "--hue": `${hue}` } as CSSProperties}
            onClick={() => choose(hue)}
          />
        ))}
      </div>
    </Field>
  );
}

/** プロジェクトフォルダ（本体）。「変更…」で選び直す（確かめてから変える） */
function FolderRow({ project }: { project: Project }) {
  // git で管理していなければ、ここからも始められるようにする（ファイル・変更・履歴のタブと同じ）
  const git = useProjectGitState(useWorkplace(project.id));
  const { plain } = git;
  return (
    <Field
      as="div"
      label={PROJECT_FOLDER_ITEM_NAME.label}
      help={
        <>
          AI が作業するフォルダです（チャットで「プロジェクトフォルダ」と言えば、AI はここのことだと分かります）。フォルダを移した・別の場所に置き直したときに選び直します。チャット・設定はそのまま引き継ぎ、次の指示から新しいフォルダで動きます。
          {plain && <>このフォルダは git で管理していません（{GIT_FEATURES}は使えません）。</>}
        </>
      }
    >
      <div className="input-row">
        <input type="text" aria-label={PROJECT_FOLDER_ITEM_NAME.label} value={project.repo_path} readOnly />
        {inDesktopApp() && (
          <button type="button" className="btn" onClick={() => void changeProjectFolder(project)}>
            変更…
          </button>
        )}
        {plain && (
          <button type="button" className="btn" onClick={async () => {
              if (await startProjectGit(project.id)) git.refresh();
            }}>
            git の管理を始める…
          </button>
        )}
      </div>
      {/* ほかのプロジェクトとフォルダが被っていれば（同じ・その中・中にある）、いつも知らせる */}
      <FolderOverlapNotice path={project.repo_path} except={project.id} same="warn" />
    </Field>
  );
}
