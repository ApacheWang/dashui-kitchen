package com.dashuikitchen.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TakeoutAgent")
public class TakeoutAgentPlugin extends Plugin {

    private boolean isPackageInstalled(String pkg) {
        try {
            getContext().getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private String resolvePackage(String platformId) {
        if ("meituan".equals(platformId)) {
            if (isPackageInstalled("com.sankuai.meituan.takeoutnew")) return "com.sankuai.meituan.takeoutnew";
            if (isPackageInstalled("com.sankuai.meituan")) return "com.sankuai.meituan";
        } else if ("eleme".equals(platformId)) {
            if (isPackageInstalled("me.ele")) return "me.ele";
            if (isPackageInstalled("com.taobao.taobao")) return "com.taobao.taobao";
        } else if ("jd".equals(platformId)) {
            if (isPackageInstalled("com.jingdong.app.mall")) return "com.jingdong.app.mall";
        }
        // Auto fallback to any installed delivery app
        String[] order = {
                "com.sankuai.meituan.takeoutnew",
                "me.ele",
                "com.sankuai.meituan",
                "com.jingdong.app.mall",
                "com.taobao.taobao"
        };
        for (String p : order) {
            if (isPackageInstalled(p)) return p;
        }
        return null;
    }

    private String labelForPackage(String pkg) {
        if ("com.sankuai.meituan.takeoutnew".equals(pkg)) return "美团外卖";
        if ("com.sankuai.meituan".equals(pkg)) return "美团";
        if ("me.ele".equals(pkg)) return "饿了么";
        if ("com.taobao.taobao".equals(pkg)) return "淘宝闪购";
        if ("com.jingdong.app.mall".equals(pkg)) return "京东秒送";
        return "外卖平台";
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("accessibilityEnabled", FoodOrderAccessibilityService.isServiceConnected());
        ret.put("running", FoodOrderAccessibilityService.isTaskRunning());
        ret.put("statusMessage", FoodOrderAccessibilityService.getCurrentStatusMessage());

        JSArray installed = new JSArray();
        if (isPackageInstalled("com.sankuai.meituan.takeoutnew") || isPackageInstalled("com.sankuai.meituan")) {
            installed.put("meituan");
        }
        if (isPackageInstalled("me.ele") || isPackageInstalled("com.taobao.taobao")) {
            installed.put("eleme");
        }
        if (isPackageInstalled("com.jingdong.app.mall")) {
            installed.put("jd");
        }
        ret.put("installedPlatforms", installed);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void startAutoOrder(PluginCall call) {
        if (!FoodOrderAccessibilityService.isServiceConnected()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needPermission", true);
            ret.put("message", "请先在系统「无障碍 → 已下载的应用」中开启「大睡食堂 · 自动点外卖 Agent」");
            call.resolve(ret);
            return;
        }

        String platformId = call.getString("platform", "meituan");
        String keyword = call.getString("keyword", "潮汕牛肉粿条");
        String dishName = call.getString("dishName", keyword);
        String orderNote = call.getString("orderNote", "少油少盐免辣");
        int budget = call.getInt("budget", 35);
        String aiBaseUrl = call.getString("aiBaseUrl", "");
        String aiModel = call.getString("aiModel", "");
        String aiApiKey = call.getString("aiApiKey", "");

        String targetPkg = resolvePackage(platformId);
        if (targetPkg == null) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("message", "未检测到美团/饿了么/淘宝/京东外卖 App");
            call.resolve(ret);
            return;
        }

        // Copy anti-reflux remark to clipboard as convenience backup
        try {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null && orderNote != null) {
                cm.setPrimaryClip(ClipData.newPlainText("dashui_note", orderNote));
            }
        } catch (Exception ignored) {}

        FoodOrderAccessibilityService.OrderTask task = new FoodOrderAccessibilityService.OrderTask();
        task.targetPackage = targetPkg;
        task.platformName = labelForPackage(targetPkg);
        task.keyword = keyword;
        task.dishName = dishName;
        task.orderNote = orderNote;
        task.budget = budget;
        task.aiBaseUrl = aiBaseUrl;
        task.aiModel = aiModel;
        task.aiApiKey = aiApiKey;

        FoodOrderAccessibilityService.startTask(task);

        Intent launchIntent = getContext().getPackageManager().getLaunchIntentForPackage(targetPkg);
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            getContext().startActivity(launchIntent);
        }

        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("targetPackage", targetPkg);
        ret.put("platformName", task.platformName);
        ret.put("llmEnabled", task.useLlm());
        ret.put("message", "🤖 已拉起「" + task.platformName + "」开始自动点单，付款前会自动停手交给你！");
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAutoOrder(PluginCall call) {
        FoodOrderAccessibilityService.stopTask("已停止自动点单");
        call.resolve();
    }
}
