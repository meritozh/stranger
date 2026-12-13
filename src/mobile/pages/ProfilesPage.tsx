import { safeAreaInsets, Scroll, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { ConfigWorkspace } from "../../components/ConfigResourceSections";
import { ProfileModals } from "../../components/ProfileModals";
import type { createProfilesController } from "../../features/profiles";
import { mobileScrollbarBottomInset, mobileScrollBottomPadding } from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function ProfilesPage(props: { ctrl: ProfilesController }) {
  const insets = safeAreaInsets();

  return (
    <NavPage
      title={t("nav.profiles")}
      headerLargeTitle={false}
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <Scroll
          class="flex-1"
          keyboardDismissMode="on-drag"
          contentClass="px-4 pt-2 gap-4"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        >
          <ConfigWorkspace ctrl={props.ctrl} layout="mobile" />
        </Scroll>

        <ProfileModals ctrl={props.ctrl} layout="mobile" />
      </View>
    </NavPage>
  );
}
