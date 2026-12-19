import { effect, Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { createToolboxController } from "../features/toolbox";
import { ActionButton, ModalDialog, SectionHeader } from "../ui";
import { SiteProbeCard } from "./ToolboxCards";

export function SiteProbeModal(props: {
  open: () => boolean;
  onClose: () => void;
}) {
  const ctrl = createToolboxController();

  effect(() => {
    if (props.open() && ctrl.probeItems().length === 0 && !ctrl.probeBusy()) {
      void Promise.resolve().then(() => ctrl.runSiteProbes());
    }
  });

  return (
    <ModalDialog
      open={props.open()}
      onClose={props.onClose}
      maxWidthClass="max-w-xl"
      accessibilityLabel={t("proxies.probeModalTitle")}
    >
      <SectionHeader
        title={t("proxies.probeModalTitle")}
        subtitle={t("proxies.probeModalSub")}
      />

      <Scroll style={{ maxHeight: 380 }} contentClass="gap-2.5">
        <If
          when={ctrl.probeItems().length > 0}
          else={
            <View class="py-8 items-center justify-center">
              <Text class="text-xs text-muted-foreground">
                {ctrl.probeBusy() ? t("status.processing") : t("proxies.probeEmpty")}
              </Text>
            </View>
          }
        >
          <View class="grid grid-cols-2 auto-rows-fr gap-2.5">
            <Each of={ctrl.probeItems()} key={(item) => item.name}>
              {(item) => <SiteProbeCard item={item} layout="desktop" />}
            </Each>
          </View>
        </If>
      </Scroll>

      <View class="flex-row items-center justify-end gap-2 pt-1">
        <ActionButton
          label={t("common.close")}
          size="sm"
          onPress={props.onClose}
        />
        <ActionButton
          label={t("proxies.probeRetest")}
          icon="bolt"
          variant="primary"
          size="sm"
          busy={ctrl.probeBusy()}
          onPress={() => void ctrl.runSiteProbes()}
        />
      </View>
    </ModalDialog>
  );
}