import { mount, platform } from "nsh";
import { DesktopApp } from "./src/desktop/DesktopApp";
import { MobileApp } from "./src/mobile/MobileApp";

mount(() => (platform.desktop ? <DesktopApp /> : <MobileApp />));
