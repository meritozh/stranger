import { keyboardFrame, safeAreaInsets, View } from "nsh";
import { type EditorRef, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import type {
  createProfilesController,
  YamlEditorTarget,
} from "../../features/profiles";
import { ActionButton, Card, CodeEditor, StatusPill, TextField } from "../../ui";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function YamlEditorPage(props: {
  ctrl: ProfilesController;
  target: YamlEditorTarget;
}) {
  const insets = safeAreaInsets();
  let editorHandle: EditorRef | null = null;

  return (
    <NavPage
      title={
        props.target.kind === "override"
          ? props.ctrl.editorName().trim() || props.target.title
          : props.target.title
      }
      headerLargeTitle={false}
      hidesBottomBarWhenPushed
      popOnSwipe
      onDismiss={() => props.ctrl.editorTarget.set(null)}
      ios={{
        headerRightItems: props.target.readonly
          ? []
          : [
              {
                key: "save-yaml",
                label: t("common.save"),
                disabled: props.ctrl.busy() === "save-yaml",
                sharesBackground: false,
                onPress: () => void props.ctrl.saveEditor(props.target),
              },
            ],
      }}
      headerRight={
        <If when={!props.target.readonly}>
          <ActionButton
            label={t("common.save")}
            variant="primary"
            size="sm"
            busy={props.ctrl.busy() === "save-yaml"}
            onPress={() => void props.ctrl.saveEditor(props.target)}
          />
        </If>
      }
    >
      <View
        class="flex-1 min-h-0 bg-background px-4 pt-2 gap-3"
        style={{
          paddingBottom: Math.max(insets().bottom + 12, keyboardFrame().height + 12),
        }}
      >
        <Card class="p-3 gap-2.5">
          <If when={props.target.kind === "override" && !props.target.readonly}>
            <View class="gap-2">
              <TextField
                label={t("profiles.nameLabel")}
                value={props.ctrl.editorName()}
                onChange={(v) => props.ctrl.editorName.set(v)}
                placeholder={t("profiles.namePlaceholder")}
              />
              <TextField
                label={t("profiles.descLabel")}
                value={props.ctrl.editorDesc()}
                onChange={(v) => props.ctrl.editorDesc.set(v)}
                placeholder={t("profiles.descPlaceholder")}
              />
            </View>
          </If>

          <View class="flex-row items-center gap-2">
            <TextField
              search
              returnKeyType="search"
              value={props.ctrl.editorSearch()}
              onChange={(v) => props.ctrl.editorSearch.set(v)}
              placeholder={t("profiles.findPlaceholder")}
              class="flex-1 min-w-0"
            />
            <ActionButton
              label={props.ctrl.editorSoftWrap() ? t("profiles.wrapOn") : t("profiles.wrapOff")}
              size="sm"
              onPress={() => props.ctrl.editorSoftWrap.update((v) => !v)}
            />
          </View>

          <View class="flex-row items-center justify-between gap-2 flex-wrap">
            <StatusPill
              label={
                props.target.readonly
                  ? t("profiles.readonlyPreview")
                  : t("profiles.yamlLines", { lines: props.ctrl.editorLineCount() })
              }
              tone={props.target.readonly ? "neutral" : "primary"}
            />
            <If when={props.ctrl.editorSearch().trim().length > 0}>
              <View class="flex-row items-center gap-2">
                <ActionButton
                  label={t("profiles.findPrev")}
                  size="sm"
                  onPress={() => editorHandle?.run("findPrevious")}
                />
                <ActionButton
                  label={t("profiles.findNext")}
                  size="sm"
                  onPress={() => editorHandle?.run("findNext")}
                />
              </View>
            </If>
          </View>
        </Card>

        <CodeEditor
          value={props.ctrl.editorText()}
          onChange={(v) => props.ctrl.editorText.set(v)}
          language="yaml"
          readOnly={props.target.readonly}
          softWrap={props.ctrl.editorSoftWrap()}
          searchQuery={props.ctrl.editorSearch()}
          editorRef={(r) => (editorHandle = r)}
          class="flex-1 min-h-0"
        />
      </View>
    </NavPage>
  );
}
