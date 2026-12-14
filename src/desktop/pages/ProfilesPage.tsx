import { Scroll, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";
import { t } from "nsh/i18n";
import { ConfigWorkspace } from "../../components/ConfigResourceSections";
import { ProfileModals } from "../../components/ProfileModals";
import { createProfilesController } from "../../features/profiles";
import { ActionButton, Card, CodeEditor, StatusPill, TextField } from "../../ui";

export function ProfilesPage() {
  const ctrl = createProfilesController();
  let editorHandle: EditorRef | null = null;

  return (
    <View class="flex-1 min-h-0">
      <If
        when={ctrl.editorTarget()}
        else={
          <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
            <ConfigWorkspace ctrl={ctrl} layout="desktop" />
          </Scroll>
        }
      >
        {(target) => (
          <View class="flex-1 min-h-0 px-6 pt-1 pb-5 gap-3">
            <Card class="p-3 gap-2.5">
              <View class="flex-row items-center justify-between gap-3 flex-wrap">
                <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                  <ActionButton
                    label={t("common.backToList")}
                    size="sm"
                    onPress={ctrl.closeEditor}
                  />
                  <View class="flex-1 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Text class="line-clamp-1 text-[14px] font-semibold text-foreground">
                        {target().kind === "override"
                          ? ctrl.editorName().trim() || target().title
                          : target().title}
                      </Text>
                      <StatusPill
                        label={
                          target().readonly
                            ? t("profiles.readonlyPreview")
                            : t("profiles.yamlLines", { lines: ctrl.editorLineCount() })
                        }
                        tone={target().readonly ? "neutral" : "primary"}
                      />
                    </View>
                  </View>
                </View>

                <View class="flex-row items-center gap-2">
                  <ActionButton
                    label={
                      ctrl.editorSoftWrap() ? t("profiles.wrapOn") : t("profiles.wrapOff")
                    }
                    size="sm"
                    onPress={() => ctrl.editorSoftWrap.update((v) => !v)}
                  />
                  <If when={!target().readonly}>
                    <ActionButton
                      label={t("profiles.saveAndReload")}
                      variant="primary"
                      size="sm"
                      busy={ctrl.busy() === "save-yaml"}
                      onPress={() => void ctrl.saveEditor()}
                    />
                  </If>
                </View>
              </View>

              <If when={target().kind === "override" && !target().readonly}>
                <View class="flex-row items-center gap-2.5 flex-wrap">
                  <TextField
                    label={t("profiles.nameLabel")}
                    value={ctrl.editorName()}
                    onChange={(v) => ctrl.editorName.set(v)}
                    placeholder={t("profiles.namePlaceholder")}
                    class="flex-1 min-w-[180px]"
                  />
                  <TextField
                    label={t("profiles.descLabel")}
                    value={ctrl.editorDesc()}
                    onChange={(v) => ctrl.editorDesc.set(v)}
                    placeholder={t("profiles.descPlaceholder")}
                    class="flex-1 min-w-[200px]"
                  />
                </View>
              </If>

              <View class="flex-row items-center gap-2">
                <TextField
                  search
                  value={ctrl.editorSearch()}
                  onChange={(v) => ctrl.editorSearch.set(v)}
                  placeholder={t("profiles.findPlaceholder")}
                  class="flex-1"
                />
                <If when={ctrl.editorSearch().trim().length > 0}>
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
                </If>
              </View>
            </Card>

            <CodeEditor
              value={ctrl.editorText()}
              onChange={(v) => ctrl.editorText.set(v)}
              language="yaml"
              readOnly={target().readonly}
              softWrap={ctrl.editorSoftWrap()}
              searchQuery={ctrl.editorSearch()}
              editorRef={(r) => (editorHandle = r)}
              class="flex-1 min-h-0"
            />
          </View>
        )}
      </If>

      <ProfileModals ctrl={ctrl} layout="desktop" />
    </View>
  );
}
