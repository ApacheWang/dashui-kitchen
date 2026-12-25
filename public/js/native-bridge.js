// Unified Native Bridge: activates Capacitor native plugins inside Android/iOS App,
// and gracefully falls back to Web APIs inside desktop/mobile browsers.

function getCap() {
  return window.Capacitor || null;
}

export function isNativeApp() {
  const cap = getCap();
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export async function syncNativeStatusBar(theme = 'dark') {
  try {
    const StatusBar = getCap()?.Plugins?.StatusBar;
    if (!StatusBar) return;
    await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    if (theme === 'dark') {
      await StatusBar.setStyle({ style: 'DARK' }).catch(() => {});
      await StatusBar.setBackgroundColor({ color: '#1B2030' }).catch(() => {});
    } else {
      await StatusBar.setStyle({ style: 'LIGHT' }).catch(() => {});
      await StatusBar.setBackgroundColor({ color: '#FFFFFF' }).catch(() => {});
    }
  } catch {
    // web fallback
  }
}

export async function hapticTap(style = 'Light') {
  try {
    const Haptics = getCap()?.Plugins?.Haptics;
    if (Haptics?.impact) {
      await Haptics.impact({ style });
      return;
    }
    if (isNativeApp() && navigator.vibrate) navigator.vibrate(12);
  } catch {
    // optional
  }
}

export async function scheduleDailyBigSleepReminders(bedtime = '23:00', dinnerGapHours = 3) {
  const [bh, bm] = String(bedtime).split(':').map((v) => Number(v) || 0);
  const bedMin = bh * 60 + bm;
  const toHM = (mins) => {
    const w = ((Math.round(mins) % 1440) + 1440) % 1440;
    return { hour: Math.floor(w / 60), minute: w % 60 };
  };

  const scheduleDefs = [
    { id: 101, ...toHM(11 * 60), title: '💧 大水理论打卡', body: '强者喝大水！放下代码喝 300ml 温水，下午前额叶更清醒。' },
    { id: 102, ...toHM(15 * 60 + 30), title: '💧 下午补水 + 咖啡倒计时', body: '喝口大水，准备停掉今天最后一杯咖啡，晚上更好入睡。' },
    { id: 103, ...toHM(bedMin - dinnerGapHours * 60 - 45), title: '🍲 今晚吃什么？大睡 Agent 待命', body: '距离晚饭红线只剩 45 分钟，点开大睡食堂一键决定做饭或避坑外卖。' },
    { id: 104, ...toHM(bedMin - dinnerGapHours * 60), title: '🥢 晚饭放下筷子红线', body: `距离 ${bedtime} 大睡还有 ${dinnerGapHours} 小时，胃该下班啦，不反酸才能深睡！` },
    { id: 105, ...toHM(bedMin - 45), title: '🌙 手机断电 · 准备大睡', body: 'AI 负责 24 小时卷，你现在唯一的任务就是洗漱上床睡大觉。' },
  ];

  const LocalNotifications = getCap()?.Plugins?.LocalNotifications;
  if (LocalNotifications) {
    const perm = await LocalNotifications.requestPermissions();
    if (perm?.display !== 'granted') {
      return { ok: false, message: '请在系统设置中开启通知权限，才能准点提醒喝水和大睡' };
    }
    await LocalNotifications.cancel({ notifications: scheduleDefs.map((n) => ({ id: n.id })) }).catch(() => {});
    await LocalNotifications.schedule({
      notifications: scheduleDefs.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        schedule: { on: { hour: n.hour, minute: n.minute }, repeats: true, allowWhileIdle: true },
      })),
    });
    return { ok: true, mode: 'native', count: scheduleDefs.length, message: `🔔 已注册 ${scheduleDefs.length} 个手机系统级每日定时提醒（喝水/开饭/封筷/大睡）！` };
  }

  // Web Notification fallback
  if ('Notification' in window) {
    const p = await Notification.requestPermission();
    if (p === 'granted') {
      new Notification('🌙 大睡食堂提醒已激活', {
        body: `今晚 ${bedtime} 目标大睡，最晚 ${String(toHM(bedMin - dinnerGapHours * 60).hour).padStart(2, '0')}:${String(toHM(bedMin - dinnerGapHours * 60).minute).padStart(2, '0')} 放下筷子！安装原生 App 可获锁屏离线定时推送。`,
      });
      return { ok: true, mode: 'web', count: 1, message: '🔔 已开启浏览器提醒（打包安装 Android/iOS 原生 App 后支持全天离线锁屏准点推送）' };
    }
  }
  return { ok: false, message: '浏览器未授予通知权限，建议安装原生 App 开启系统级定时提醒' };
}

export async function openExternalDeliveryApp(platform, keyword) {
  const isMobile = isNativeApp() || /Android|iPhone|iPad|iPod|HarmonyOS/i.test(navigator.userAgent);
  const schemeUrl = platform.scheme(keyword);
  const webUrl = platform.webUrl(keyword);

  const AppLauncher = getCap()?.Plugins?.AppLauncher;
  if (isNativeApp() && AppLauncher?.openUrl) {
    try {
      const can = await AppLauncher.canOpenUrl({ url: schemeUrl });
      if (can?.value) {
        await AppLauncher.openUrl({ url: schemeUrl });
        return 'app';
      }
    } catch {
      // fallback to webUrl
    }
    await AppLauncher.openUrl({ url: webUrl }).catch(() => window.open(webUrl, '_blank'));
    return 'web';
  }

  window.open(isMobile ? schemeUrl : webUrl, '_blank', 'noopener,noreferrer');
  return isMobile ? 'app' : 'web';
}

export async function getTakeoutAgentStatus() {
  try {
    const plugin = getCap()?.Plugins?.TakeoutAgent;
    if (plugin?.getStatus) {
      return await plugin.getStatus();
    }
  } catch {
    // web fallback
  }
  return {
    accessibilityEnabled: false,
    running: false,
    statusMessage: '浏览器预览模式（安装 Android App 解锁自动点单到付款页）',
    installedPlatforms: [],
    webOnly: true,
  };
}

export async function openTakeoutAccessibilitySettings() {
  const plugin = getCap()?.Plugins?.TakeoutAgent;
  if (plugin?.openAccessibilitySettings) {
    await plugin.openAccessibilitySettings();
    return true;
  }
  return false;
}

export async function startNativeAutoOrder(options) {
  const plugin = getCap()?.Plugins?.TakeoutAgent;
  if (!plugin?.startAutoOrder) {
    return { started: false, webOnly: true, message: '请在 Android 原生 App 中使用「一键自动点到付款页」功能' };
  }
  return await plugin.startAutoOrder(options);
}

export async function stopNativeAutoOrder() {
  const plugin = getCap()?.Plugins?.TakeoutAgent;
  if (plugin?.stopAutoOrder) {
    await plugin.stopAutoOrder();
  }
}

export async function sharePosterCanvas(canvas, filename, title = '我的大睡理论践行日报') {
  const Share = getCap()?.Plugins?.Share;
  const Filesystem = getCap()?.Plugins?.Filesystem;

  if (isNativeApp() && Share?.share && Filesystem?.writeFile) {
    try {
      const base64Data = canvas.toDataURL('image/png').split(',')[1];
      const saved = await Filesystem.writeFile({
        path: filename,
        data: base64Data,
        directory: 'CACHE',
      });
      await Share.share({
        title,
        text: '电脑端 Agent 负责 Coding，手机端 Agent 负责更好的生活 — 来自开源「大睡食堂」🌙',
        url: saved.uri,
        dialogTitle: '分享到小红书 / 微信',
      });
      return 'native-share';
    } catch {
      // fall through to download
    }
  }

  // Try Web Share API with file on mobile browsers
  try {
    if (navigator.canShare) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
        return 'web-share';
      }
    }
  } catch {
    // user cancelled or unsupported -> download fallback
  }

  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
  return 'download';
}
