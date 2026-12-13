import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { ruleProxyTone, type createRulesController } from "../features/rules";
import { customRules, isProcessRuleType, openQuickRuleModal, supportsProcessRouting } from "../store/appStore";
import { ActionButton, Card, SectionHeader, StatusPill, ToggleSwitch } from "../ui";

type RulesController = ReturnType<typeof createRulesController>;

export function CustomRulesCard(props: { ctrl: RulesController }) {
  return (
    <Card class="gap-3">
      <SectionHeader
        title={t("customRules.sectionTitle", { count: customRules().length })}
        subtitle={
          supportsProcessRouting
            ? t("customRules.sectionSub")
            : t("customRules.sectionSubHostOnly")
        }
        right={
          <ActionButton
            label={t("customRules.addRule")}
            icon="plus"
            variant="primary"
            size="sm"
            onPress={() =>
              openQuickRuleModal({
                ruleType: "DOMAIN-SUFFIX",
                payload: "",
              })
            }
          />
        }
      />

      <If
        when={customRules().length > 0}
        else={
          <Text class="text-xs text-muted-foreground py-1">
            {supportsProcessRouting
              ? t("customRules.emptyHint")
              : t("customRules.emptyHintHostOnly")}
          </Text>
        }
      >
        <View class="gap-2">
          <Each of={customRules()} key={(r) => r.id}>
            {(r, idx) => {
              const isUnsupported = () =>
                !supportsProcessRouting && isProcessRuleType(r().ruleType);
              return (
                <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
                  <View class="flex-row items-center justify-between gap-3">
                    <View class="flex-1 gap-0.5">
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <StatusPill label={r().ruleType} tone="neutral" />
                        <Text class="text-xs font-semibold text-foreground">
                          {r().ruleType === "MATCH" ? t("rules.globalFallback") : r().payload}
                        </Text>
                        <StatusPill label={r().target} tone={ruleProxyTone(r().target)} />
                        <If when={isUnsupported()}>
                          <StatusPill label={t("customRules.unsupportedOnDevice")} tone="warning" />
                        </If>
                      </View>
                      <If when={r().note}>
                        <Text class="text-[11px] text-muted-foreground">{r().note}</Text>
                      </If>
                    </View>
                    <ToggleSwitch
                      checked={r().enabled}
                      disabled={isUnsupported()}
                      accessibilityLabel={r().payload}
                      onChange={(checked) => void props.ctrl.handleToggleCustomRule(r().id, checked)}
                    />
                  </View>

                  <View class="flex-row items-center gap-2 flex-wrap">
                    <If when={idx() > 0}>
                      <ActionButton
                        label={t("common.moveUp")}
                        size="sm"
                        onPress={() => void props.ctrl.handleMoveCustomRule(r().id, "up")}
                      />
                    </If>
                    <If when={idx() + 1 < customRules().length}>
                      <ActionButton
                        label={t("common.moveDown")}
                        size="sm"
                        onPress={() => void props.ctrl.handleMoveCustomRule(r().id, "down")}
                      />
                    </If>
                    <ActionButton
                      label={t("common.delete")}
                      variant="danger"
                      size="sm"
                      onPress={() => void props.ctrl.handleDeleteCustomRule(r().id)}
                    />
                  </View>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </Card>
  );
}
