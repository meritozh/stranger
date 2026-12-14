import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { ruleEffectiveNoResolve } from "../features/quickRule";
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
        stackRightOnMobile
        right={
          <View class="flex-row items-center gap-2 flex-wrap">
            <ActionButton
              label={t("customRules.addRule")}
              icon="plus"
              variant="primary"
              size="sm"
              onPress={() =>
                openQuickRuleModal({
                  mode: "form",
                  ruleType: "RULE-SET",
                  payload: "",
                })
              }
            />
            <ActionButton
              label={t("customRules.batchYamlBtn")}
              size="sm"
              onPress={() =>
                openQuickRuleModal({
                  mode: "yaml",
                  ruleType: "RULE-SET",
                  payload: "",
                })
              }
            />
          </View>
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
                          {r().ruleType.toUpperCase() === "MATCH"
                            ? t("rules.globalFallback")
                            : r().payload}
                        </Text>
                        <StatusPill label={r().target} tone={ruleProxyTone(r().target)} />
                        <If when={r().ruleType.toUpperCase() !== "MATCH" && ruleEffectiveNoResolve(r())}>
                          <StatusPill label="no-resolve" tone="neutral" />
                        </If>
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
                      accessibilityLabel={r().payload || r().ruleType}
                      onChange={(checked) => void props.ctrl.handleToggleCustomRule(r().id, checked)}
                    />
                  </View>

                  <View class="flex-row items-center gap-2 flex-wrap">
                    <ActionButton
                      label={t("common.edit")}
                      size="sm"
                      onPress={() =>
                        openQuickRuleModal({
                          id: r().id,
                          mode: "form",
                          ruleType: r().ruleType,
                          payload: r().payload,
                          target: r().target,
                          noResolve: ruleEffectiveNoResolve(r()),
                          note: r().note,
                        })
                      }
                    />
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