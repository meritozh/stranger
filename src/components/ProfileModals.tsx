import { Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { createProfilesController } from "../features/profiles";
import {
  ActionButton,
  CodeEditor,
  ModalDialog,
  SectionHeader,
  TextField,
} from "../ui";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function ProfileModals(props: {
  ctrl: ProfilesController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  return (
    <>
      <ModalDialog
        open={props.ctrl.showUrlModal()}
        onClose={() => props.ctrl.showUrlModal.set(false)}
        accessibilityLabel={t("profiles.importModalTitle")}
      >
        <SectionHeader
          title={t("profiles.importModalTitle")}
          subtitle={t("profiles.importModalSub")}
        />
        <If
          when={isDesktop()}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <TextField
                label={t("profiles.subUrlLabel")}
                value={props.ctrl.urlInput()}
                onChange={(v) => props.ctrl.urlInput.set(v)}
                placeholder={t("profiles.subUrlPlaceholder")}
                keyboardType="url"
                returnKeyType="next"
              />
              <TextField
                label={t("profiles.remarkLabel")}
                value={props.ctrl.nameInput()}
                onChange={(v) => props.ctrl.nameInput.set(v)}
                placeholder={t("profiles.remarkPlaceholder")}
                returnKeyType="done"
                onSubmit={() => void props.ctrl.handleImportUrl()}
              />
            </Scroll>
          }
        >
          <View class="gap-3">
            <TextField
              label={t("profiles.subUrlLabel")}
              value={props.ctrl.urlInput()}
              onChange={(v) => props.ctrl.urlInput.set(v)}
              placeholder={t("profiles.subUrlPlaceholder")}
            />
            <TextField
              label={t("profiles.remarkLabel")}
              value={props.ctrl.nameInput()}
              onChange={(v) => props.ctrl.nameInput.set(v)}
              placeholder={t("profiles.remarkPlaceholder")}
            />
          </View>
        </If>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => props.ctrl.showUrlModal.set(false)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("profiles.importAndActivate")}
                  variant="primary"
                  busy={props.ctrl.busy() === "import-url"}
                  onPress={() => void props.ctrl.handleImportUrl()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => props.ctrl.showUrlModal.set(false)}
            />
            <ActionButton
              label={t("profiles.importAndActivate")}
              variant="primary"
              busy={props.ctrl.busy() === "import-url"}
              onPress={() => void props.ctrl.handleImportUrl()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={props.ctrl.showNodeModal()}
        onClose={() => props.ctrl.showNodeModal.set(false)}
        maxWidthClass="max-w-xl"
        accessibilityLabel={t("customNodes.modalTitle")}
      >
        <SectionHeader
          title={t("customNodes.modalTitle")}
          subtitle={t("customNodes.modalSub")}
        />
        <If
          when={isDesktop()}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <CodeEditor
                value={props.ctrl.nodeUriInput()}
                onChange={(v) => props.ctrl.nodeUriInput.set(v)}
                language="yaml"
                class="h-44"
              />
              <Text class="text-[11px] text-muted-foreground">
                {t("customNodes.modalPlaceholder")}
              </Text>
            </Scroll>
          }
        >
          <View class="gap-3">
            <CodeEditor
              value={props.ctrl.nodeUriInput()}
              onChange={(v) => props.ctrl.nodeUriInput.set(v)}
              language="yaml"
              class="h-44"
            />
            <Text class="text-[11px] text-muted-foreground">
              {t("customNodes.modalPlaceholder")}
            </Text>
          </View>
        </If>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => props.ctrl.showNodeModal.set(false)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("customNodes.importBtn")}
                  variant="primary"
                  busy={props.ctrl.busy() === "import-node"}
                  onPress={() => void props.ctrl.handleImportNodeUri()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => props.ctrl.showNodeModal.set(false)}
            />
            <ActionButton
              label={t("customNodes.importBtn")}
              variant="primary"
              busy={props.ctrl.busy() === "import-node"}
              onPress={() => void props.ctrl.handleImportNodeUri()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={props.ctrl.showCreateModal() !== null}
        onClose={() => props.ctrl.showCreateModal.set(null)}
        maxWidthClass="max-w-2xl"
        accessibilityLabel={t("profiles.createProfileTitle")}
      >
        <SectionHeader
          title={
            props.ctrl.showCreateModal() === "override"
              ? t("profiles.createOverrideTitle")
              : t("profiles.createProfileTitle")
          }
        />
        <If
          when={isDesktop()}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <TextField
                label={t("profiles.nameLabel")}
                value={props.ctrl.createName()}
                onChange={(v) => props.ctrl.createName.set(v)}
                placeholder={t("profiles.namePlaceholder")}
              />
              <If when={props.ctrl.showCreateModal() === "override"}>
                <TextField
                  label={t("profiles.descLabel")}
                  value={props.ctrl.createDesc()}
                  onChange={(v) => props.ctrl.createDesc.set(v)}
                  placeholder={t("profiles.descPlaceholder")}
                />
              </If>
              <CodeEditor
                value={props.ctrl.createYaml()}
                onChange={(v) => props.ctrl.createYaml.set(v)}
                language="yaml"
                class="h-56"
              />
            </Scroll>
          }
        >
          <View class="gap-3">
            <TextField
              label={t("profiles.nameLabel")}
              value={props.ctrl.createName()}
              onChange={(v) => props.ctrl.createName.set(v)}
              placeholder={t("profiles.namePlaceholder")}
            />
            <If when={props.ctrl.showCreateModal() === "override"}>
              <TextField
                label={t("profiles.descLabel")}
                value={props.ctrl.createDesc()}
                onChange={(v) => props.ctrl.createDesc.set(v)}
                placeholder={t("profiles.descPlaceholder")}
              />
            </If>
            <CodeEditor
              value={props.ctrl.createYaml()}
              onChange={(v) => props.ctrl.createYaml.set(v)}
              language="yaml"
              class="h-64"
            />
          </View>
        </If>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => props.ctrl.showCreateModal.set(null)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.save")}
                  variant="primary"
                  busy={props.ctrl.busy() === "create"}
                  onPress={() => void props.ctrl.handleCreateSubmit()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => props.ctrl.showCreateModal.set(null)}
            />
            <ActionButton
              label={t("common.save")}
              variant="primary"
              busy={props.ctrl.busy() === "create"}
              onPress={() => void props.ctrl.handleCreateSubmit()}
            />
          </View>
        </If>
      </ModalDialog>
    </>
  );
}
