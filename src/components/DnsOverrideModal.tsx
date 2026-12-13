import { Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { createSettingsController } from "../features/settings";
import { isIOS } from "../store/appStore";
import type { DnsEnhancedMode } from "../types";
import {
  ActionButton,
  ModalDialog,
  SectionHeader,
  SelectField,
  TextField,
  ToggleSwitch,
} from "../ui";

type SettingsController = ReturnType<typeof createSettingsController>;

export function DnsOverrideModal(props: {
  ctrl: SettingsController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  return (
    <ModalDialog
      open={props.ctrl.showDnsModal()}
      onClose={() => props.ctrl.showDnsModal.set(false)}
      maxWidthClass="max-w-xl"
      accessibilityLabel={t("settings.dnsModalTitle")}
    >
      <SectionHeader
        title={t("settings.dnsModalTitle")}
        subtitle={t("settings.dnsModalSub")}
      />

      <Scroll
        class={isDesktop() ? "" : "flex-1 min-h-0"}
        keyboardDismissMode="on-drag"
        style={isDesktop() ? { maxHeight: 400 } : undefined}
        contentClass="gap-3 pb-[env(keyboard-inset-height)]"
      >
        <View class="flex-row items-end gap-3 flex-wrap">
          <SelectField<DnsEnhancedMode>
            label={t("settings.dnsEnhancedMode")}
            options={[
              { value: "fake-ip", label: "Fake-IP" },
              { value: "redir-host", label: "Redir-Host" },
            ]}
            value={props.ctrl.dnsMode}
            onChange={(v) => props.ctrl.dnsMode.set(v)}
            widthClass={isDesktop() ? "w-40" : "w-36"}
          />
          <View class="flex-1 min-w-[160px]">
            <TextField
              label={t("settings.dnsFakeIpRange")}
              value={props.ctrl.dnsFakeIpRange()}
              onChange={(v) => props.ctrl.dnsFakeIpRange.set(v)}
              placeholder="198.18.0.1/16"
            />
          </View>
        </View>

        <View class="flex-row items-center gap-6 py-0.5 flex-wrap">
          <View class="flex-row items-center gap-2.5">
            <ToggleSwitch
              checked={props.ctrl.dnsIpv6()}
              accessibilityLabel={t("settings.dnsIpv6Label")}
              onChange={(v) => props.ctrl.dnsIpv6.set(v)}
            />
            <Text class="text-xs font-medium text-foreground">
              {t("settings.dnsIpv6Label")}
            </Text>
          </View>
          <If when={!isIOS}>
            <View class="flex-row items-center gap-2.5">
              <ToggleSwitch
                checked={props.ctrl.dnsUseHosts()}
                accessibilityLabel={t("settings.dnsUseHostsLabel")}
                onChange={(v) => props.ctrl.dnsUseHosts.set(v)}
              />
              <Text class="text-xs font-medium text-foreground">
                {t("settings.dnsUseHostsLabel")}
              </Text>
            </View>
          </If>
        </View>

        <TextField
          label={t("settings.dnsDefaultNs")}
          value={props.ctrl.dnsDefaultNs()}
          onChange={(v) => props.ctrl.dnsDefaultNs.set(v)}
          placeholder="223.5.5.5, 119.29.29.29"
        />
        <TextField
          label={t("settings.dnsNameserver")}
          value={props.ctrl.dnsNameserver()}
          onChange={(v) => props.ctrl.dnsNameserver.set(v)}
          placeholder="https://doh.pub/dns-query, https://dns.alidns.com/dns-query"
        />
        <TextField
          label={t("settings.dnsFallback")}
          value={props.ctrl.dnsFallback()}
          onChange={(v) => props.ctrl.dnsFallback.set(v)}
          placeholder="https://1.1.1.1/dns-query, https://dns.google/dns-query"
        />
        <TextField
          label={t("settings.dnsFakeIpFilter")}
          value={props.ctrl.dnsFakeIpFilter()}
          onChange={(v) => props.ctrl.dnsFakeIpFilter.set(v)}
          placeholder="*.lan, *.local, +.msftconnecttest.com"
        />
      </Scroll>

      <If
        when={isDesktop()}
        else={
          <View class="gap-2 pt-1">
            <View class="flex-row items-center gap-2">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => props.ctrl.showDnsModal.set(false)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("settings.dnsSaveApply")}
                  variant="primary"
                  onPress={() => void props.ctrl.saveDnsModal()}
                />
              </View>
            </View>
            <ActionButton
              fullWidth
              label={t("settings.dnsResetDefault")}
              variant="ghost"
              size="sm"
              onPress={props.ctrl.resetDnsDraft}
            />
          </View>
        }
      >
        <View class="flex-row items-center justify-between gap-2 pt-1">
          <ActionButton
            label={t("settings.dnsResetDefault")}
            size="sm"
            onPress={props.ctrl.resetDnsDraft}
          />
          <View class="flex-row items-center gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => props.ctrl.showDnsModal.set(false)}
            />
            <ActionButton
              label={t("settings.dnsSaveApply")}
              variant="primary"
              onPress={() => void props.ctrl.saveDnsModal()}
            />
          </View>
        </View>
      </If>
    </ModalDialog>
  );
}
