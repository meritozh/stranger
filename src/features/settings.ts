import { cleanup, Clipboard, effect, openUrl, platform, signal } from "nsh";
import { Application, isAvailable as desktopAvailable } from "nsh/desktop";
import { t } from "nsh/i18n";
import {
  type AppUpdate,
  checkForUpdate,
  downloadUpdate,
  installAndRestart,
  installOnQuit,
  shellInfo,
} from "nsh/updater";
import { api } from "../api/native";
import {
  appSettings,
  DEFAULT_TRAFFIC_MONITOR,
  isIOS,
  RECOMMENDED_DNS,
  refreshStatusAndSettings,
  requestTrafficNotificationPermission,
  showToast,
  updateAppSettings,
} from "../store/appStore";
import type {
  CliInstallStatus,
  DnsEnhancedMode,
  DnsOverrideConfig,
  LanSyncSessionInfo,
  TrafficMonitorConfig,
} from "../types";

function parseList(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createSettingsController() {
  const mixedPortText = signal(String(appSettings().mixedPort));
  const httpPortText = signal(String(appSettings().httpPort ?? 0));
  const socksPortText = signal(String(appSettings().socksPort ?? 0));
  const authText = signal((appSettings().authentication ?? []).join("\n"));
  const tunExcludedText = signal((appSettings().tunExcludedRoutes ?? []).join(", "));
  const geoxMmdbText = signal(appSettings().geoxUrl?.mmdb ?? "");
  const geoxGeoipText = signal(appSettings().geoxUrl?.geoip ?? "");
  const geoxGeositeText = signal(appSettings().geoxUrl?.geosite ?? "");
  const geoxAsnText = signal(appSettings().geoxUrl?.asn ?? "");

  const ctrlPortText = signal(String(appSettings().controllerPort));
  const ctrlSecretText = signal(appSettings().controllerSecret);
  const testUrlText = signal(appSettings().latencyTestUrl);
  const coreRepoText = signal(appSettings().coreRepo);

  const updatingGeo = signal(false);
  const showDnsModal = signal(false);
  const dnsMode = signal<DnsEnhancedMode>("fake-ip");
  const dnsFakeIpRange = signal(RECOMMENDED_DNS.fakeIpRange);
  const dnsIpv6 = signal(false);
  const dnsUseHosts = signal(true);
  const dnsDefaultNs = signal(RECOMMENDED_DNS.defaultNameserver.join(", "));
  const dnsNameserver = signal(RECOMMENDED_DNS.nameserver.join(", "));
  const dnsFallback = signal(RECOMMENDED_DNS.fallback.join(", "));
  const dnsFakeIpFilter = signal(RECOMMENDED_DNS.fakeIpFilter.join(", "));

  // macOS Launch at Login
  const launchAtLogin = signal(false);
  if (desktopAvailable && platform.os === "macos") {
    void Application.launchAtLogin()
      .then((enabled) => launchAtLogin.set(Boolean(enabled)))
      .catch(() => {});
  }

  const toggleLaunchAtLogin = async (enabled: boolean) => {
    try {
      await Application.setLaunchAtLogin(enabled);
      launchAtLogin.set(enabled);
      showToast(t("toast.settingsSaved"), "success");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  // LAN QR Sync (macOS -> iOS)
  const showLanSyncModal = signal(false);
  const lanSession = signal<LanSyncSessionInfo | null>(null);
  const syncIncludeProfiles = signal(true);
  const syncIncludeOverrides = signal(true);
  const syncIncludeSettings = signal(true);
  const syncUrlInput = signal("");
  const syncBusy = signal(false);

  // App Updater (nsh/updater)
  const checkingUpdate = signal(false);
  const availableUpdate = signal<AppUpdate | null>(null);
  const downloadingUpdate = signal(false);
  const downloadPct = signal(0);

  // macOS Standalone CLI (one-click install / update / uninstall with zero residue)
  const cliStatus = signal<CliInstallStatus | null>(null);
  const cliBusy = signal(false);

  const refreshCliStatus = async () => {
    if (isIOS) return;
    try {
      const st = await api.cliStatus();
      cliStatus.set(st);
    } catch {
      // ignore if unsupported in headless env
    }
  };

  if (!isIOS) {
    void refreshCliStatus();
  }

  let currentVersion = "1.0.0";
  try {
    const info = shellInfo();
    if (info?.version) currentVersion = info.version;
  } catch {
    // fallback in headless test
  }

  effect(() => {
    const s = appSettings();
    mixedPortText.set(String(s.mixedPort));
    httpPortText.set(String(s.httpPort ?? 0));
    socksPortText.set(String(s.socksPort ?? 0));
    authText.set((s.authentication ?? []).join("\n"));
    tunExcludedText.set((s.tunExcludedRoutes ?? []).join(", "));
    geoxMmdbText.set(s.geoxUrl?.mmdb ?? "");
    geoxGeoipText.set(s.geoxUrl?.geoip ?? "");
    geoxGeositeText.set(s.geoxUrl?.geosite ?? "");
    geoxAsnText.set(s.geoxUrl?.asn ?? "");
    ctrlPortText.set(String(s.controllerPort));
    ctrlSecretText.set(s.controllerSecret);
    testUrlText.set(s.latencyTestUrl);
    coreRepoText.set(s.coreRepo);
  });

  // Poll LAN sync status while macOS QR modal is open
  effect(() => {
    if (!showLanSyncModal() || isIOS) return;
    const timer = setInterval(() => {
      void api
        .lanSyncStatus()
        .then((st) => {
          lanSession.set(st.active ? st : null);
        })
        .catch(() => {});
    }, 2000);
    cleanup(() => clearInterval(timer));
  });

  const openDnsModal = () => {
    const d = appSettings().dnsOverride ?? RECOMMENDED_DNS;
    dnsMode.set(d.enhancedMode === "redir-host" ? "redir-host" : "fake-ip");
    dnsFakeIpRange.set(d.fakeIpRange || RECOMMENDED_DNS.fakeIpRange);
    dnsIpv6.set(Boolean(d.ipv6));
    dnsUseHosts.set(d.useHosts !== false);
    dnsDefaultNs.set((d.defaultNameserver ?? RECOMMENDED_DNS.defaultNameserver).join(", "));
    dnsNameserver.set((d.nameserver ?? RECOMMENDED_DNS.nameserver).join(", "));
    dnsFallback.set((d.fallback ?? RECOMMENDED_DNS.fallback).join(", "));
    dnsFakeIpFilter.set((d.fakeIpFilter ?? RECOMMENDED_DNS.fakeIpFilter).join(", "));
    showDnsModal.set(true);
  };

  const resetDnsDraft = () => {
    dnsMode.set(RECOMMENDED_DNS.enhancedMode);
    dnsFakeIpRange.set(RECOMMENDED_DNS.fakeIpRange);
    dnsIpv6.set(RECOMMENDED_DNS.ipv6);
    dnsUseHosts.set(RECOMMENDED_DNS.useHosts);
    dnsDefaultNs.set(RECOMMENDED_DNS.defaultNameserver.join(", "));
    dnsNameserver.set(RECOMMENDED_DNS.nameserver.join(", "));
    dnsFallback.set(RECOMMENDED_DNS.fallback.join(", "));
    dnsFakeIpFilter.set(RECOMMENDED_DNS.fakeIpFilter.join(", "));
  };

  const saveDnsModal = async () => {
    const nextDns: DnsOverrideConfig = {
      enhancedMode: dnsMode(),
      fakeIpRange: dnsFakeIpRange().trim() || RECOMMENDED_DNS.fakeIpRange,
      ipv6: dnsIpv6(),
      useHosts: dnsUseHosts(),
      defaultNameserver: parseList(dnsDefaultNs()),
      nameserver: parseList(dnsNameserver()),
      fallback: parseList(dnsFallback()),
      fakeIpFilter: parseList(dnsFakeIpFilter()),
    };
    showDnsModal.set(false);
    await updateAppSettings({
      dnsOverrideEnabled: true,
      dnsOverride: nextDns,
    });
  };

  const saveNetworkFields = () => {
    const mixedPort = Number.parseInt(mixedPortText(), 10) || 7890;
    const controllerPort = Number.parseInt(ctrlPortText(), 10) || 9090;
    void updateAppSettings({
      mixedPort,
      controllerPort,
      controllerSecret: ctrlSecretText(),
      latencyTestUrl: testUrlText().trim() || "https://www.gstatic.com/generate_204",
      coreRepo: coreRepoText().trim() || "meritozh/stranger-core",
    });
  };

  const saveAdvancedKernelFields = () => {
    const httpPort = Math.max(0, Number.parseInt(httpPortText(), 10) || 0);
    const socksPort = Math.max(0, Number.parseInt(socksPortText(), 10) || 0);
    void updateAppSettings({
      httpPort,
      socksPort,
      authentication: parseList(authText()),
      tunExcludedRoutes: parseList(tunExcludedText()),
      geoxUrl: {
        mmdb: geoxMmdbText().trim(),
        geoip: geoxGeoipText().trim(),
        geosite: geoxGeositeText().trim(),
        asn: geoxAsnText().trim(),
      },
    });
  };

  const handleUpdateGeo = async () => {
    if (updatingGeo()) return;
    updatingGeo.set(true);
    try {
      await api.updateGeoDatabases();
      showToast(t("settings.geoUpdatedToast"), "success");
    } catch (err) {
      showToast(t("settings.geoUpdateFailedToast", { err: String(err) }), "error");
    } finally {
      updatingGeo.set(false);
    }
  };

  const updateTrafficMonitor = async (patch: Partial<TrafficMonitorConfig>) => {
    const current = appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR;
    if (patch.notifySystem === true) {
      await requestTrafficNotificationPermission();
    }
    await updateAppSettings({
      trafficMonitor: {
        ...DEFAULT_TRAFFIC_MONITOR,
        ...current,
        ...patch,
      },
    });
  };

  // LAN QR Sync actions
  const startOrRefreshLanSync = async () => {
    syncBusy.set(true);
    try {
      const info = await api.startLanSync({
        includeProfiles: syncIncludeProfiles(),
        includeOverrides: syncIncludeOverrides(),
        includeSettings: syncIncludeSettings(),
      });
      lanSession.set(info);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      syncBusy.set(false);
    }
  };

  const openLanSyncModal = async () => {
    showLanSyncModal.set(true);
    if (!isIOS) {
      await startOrRefreshLanSync();
    }
  };

  const closeLanSyncModal = async () => {
    showLanSyncModal.set(false);
    if (!isIOS && lanSession()?.active) {
      try {
        await api.stopLanSync();
      } catch {
        // ignore
      }
      lanSession.set(null);
    }
  };

  const handleScanLanSyncQr = async () => {
    if (syncBusy()) return;
    syncBusy.set(true);
    try {
      const res = await api.scanLanSyncQr();
      await refreshStatusAndSettings();
      showLanSyncModal.set(false);
      showToast(
        t("toast.lanSyncPulled", {
          profiles: res.profilesImported,
          overrides: res.overridesImported,
        }),
        "success",
      );
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      syncBusy.set(false);
    }
  };

  const handlePullLanSyncUrl = async () => {
    const url = syncUrlInput().trim();
    if (!url) return;
    syncBusy.set(true);
    try {
      const res = await api.pullLanSync(url);
      await refreshStatusAndSettings();
      syncUrlInput.set("");
      showLanSyncModal.set(false);
      showToast(
        t("toast.lanSyncPulled", {
          profiles: res.profilesImported,
          overrides: res.overridesImported,
        }),
        "success",
      );
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      syncBusy.set(false);
    }
  };

  // Diagnostics & Updater
  const handleOpenDir = async (kind: "config" | "logs") => {
    try {
      await api.openSystemDir(kind);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleCopyDiagnosticReport = async () => {
    try {
      const res = await api.diagnosticReport();
      await Clipboard.writeText(res.report);
      showToast(t("toast.diagCopied"), "success");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate()) return;
    checkingUpdate.set(true);
    try {
      const found = await checkForUpdate();
      availableUpdate.set(found);
      if (!found) {
        showToast(t("toast.updateUpToDate"), "info");
      }
    } catch (err) {
      showToast(t("toast.updateCheckFailed", { err: String(err) }), "error");
    } finally {
      checkingUpdate.set(false);
    }
  };

  const handleDownloadAndInstall = async (onQuitOnly = false) => {
    if (downloadingUpdate()) return;
    downloadingUpdate.set(true);
    downloadPct.set(0);
    try {
      await downloadUpdate(({ received, total }) => {
        if (total && total > 0) {
          downloadPct.set(Math.min(100, Math.round((received * 100) / total)));
        }
      });
      if (onQuitOnly) {
        await installOnQuit();
        showToast(t("toast.updateInstallOnQuit"), "success");
      } else {
        await installAndRestart();
      }
    } catch (err) {
      showToast(t("toast.updateDownloadFailed", { err: String(err) }), "error");
    } finally {
      downloadingUpdate.set(false);
    }
  };

  const handleOpenUpdateUrl = async () => {
    const upd = availableUpdate();
    if (!upd?.url) return;
    try {
      await openUrl(upd.url);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleInstallCli = async () => {
    if (cliBusy()) return;
    cliBusy.set(true);
    try {
      const st = await api.installCli();
      cliStatus.set(st);
      showToast(
        t("settings.cliInstalledToast", { path: st.installPath ?? "stranger" }),
        "success",
      );
    } catch (err) {
      const msg = String(err);
      if (!msg.includes("已取消")) {
        showToast(t("settings.cliInstallFailedToast", { err: msg }), "error");
      }
    } finally {
      cliBusy.set(false);
    }
  };

  const handleUninstallCli = async () => {
    if (cliBusy()) return;
    cliBusy.set(true);
    try {
      const st = await api.uninstallCli();
      cliStatus.set(st);
      showToast(t("settings.cliUninstalledToast"), "success");
    } catch (err) {
      const msg = String(err);
      if (!msg.includes("已取消")) {
        showToast(t("settings.cliUninstallFailedToast", { err: msg }), "error");
      }
    } finally {
      cliBusy.set(false);
    }
  };

  const handleCopyCliPathExport = async () => {
    const dir = cliStatus()?.dirPath;
    if (!dir) return;
    await Clipboard.writeText(`export PATH="${dir}:$PATH"`);
    showToast(t("settings.cliPathCopiedToast"), "success");
  };

  const handleCopyCliQuickstart = async () => {
    await Clipboard.writeText("stranger status --json");
    showToast(t("settings.cliExampleCopiedToast"), "success");
  };

  return {
    currentVersion,
    mixedPortText,
    httpPortText,
    socksPortText,
    authText,
    tunExcludedText,
    geoxMmdbText,
    geoxGeoipText,
    geoxGeositeText,
    geoxAsnText,
    ctrlPortText,
    ctrlSecretText,
    testUrlText,
    coreRepoText,
    updatingGeo,
    launchAtLogin,
    toggleLaunchAtLogin,
    showDnsModal,
    dnsMode,
    dnsFakeIpRange,
    dnsIpv6,
    dnsUseHosts,
    dnsDefaultNs,
    dnsNameserver,
    dnsFallback,
    dnsFakeIpFilter,
    openDnsModal,
    resetDnsDraft,
    saveDnsModal,
    saveNetworkFields,
    saveAdvancedKernelFields,
    handleUpdateGeo,
    updateTrafficMonitor,
    showLanSyncModal,
    lanSession,
    syncIncludeProfiles,
    syncIncludeOverrides,
    syncIncludeSettings,
    syncUrlInput,
    syncBusy,
    openLanSyncModal,
    closeLanSyncModal,
    startOrRefreshLanSync,
    handleScanLanSyncQr,
    handlePullLanSyncUrl,
    checkingUpdate,
    availableUpdate,
    downloadingUpdate,
    downloadPct,
    handleOpenDir,
    handleCopyDiagnosticReport,
    handleCheckUpdate,
    handleDownloadAndInstall,
    handleOpenUpdateUrl,
    cliStatus,
    cliBusy,
    refreshCliStatus,
    handleInstallCli,
    handleUninstallCli,
    handleCopyCliPathExport,
    handleCopyCliQuickstart,
  };
}