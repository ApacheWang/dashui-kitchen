package com.dashuikitchen.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class FoodOrderAccessibilityService extends AccessibilityService {
    private static final String TAG = "DaShuiTakeoutAgent";
    private static volatile FoodOrderAccessibilityService instance;

    public static class OrderTask {
        public String targetPackage;
        public String platformName;
        public String keyword;
        public String dishName;
        public String orderNote;
        public int budget;
        public String aiBaseUrl;
        public String aiModel;
        public String aiApiKey;
        public boolean useLlm() {
            return aiBaseUrl != null && !aiBaseUrl.trim().isEmpty()
                    && aiModel != null && !aiModel.trim().isEmpty()
                    && aiApiKey != null && !aiApiKey.trim().isEmpty();
        }
    }

    private enum Stage {
        IDLE,
        WAIT_APP,
        FIND_SEARCH,
        TYPE_QUERY,
        PICK_STORE,
        ADD_DISH,
        GO_CHECKOUT,
        FILL_REMARK,
        DONE
    }

    private static class NodeItem {
        int id;
        AccessibilityNodeInfo node;
        String text;
        String desc;
        String resId;
        String cls;
        boolean clickable;
        boolean editable;
        Rect bounds;

        String label() {
            if (text != null && !text.isEmpty()) return text;
            if (desc != null && !desc.isEmpty()) return desc;
            return "";
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private volatile OrderTask currentTask = null;
    private volatile boolean running = false;
    private volatile boolean stepInFlight = false;
    private Stage stage = Stage.IDLE;
    private int stepCount = 0;
    private int maxSteps = 22;
    private boolean enteredChannel = false;
    private boolean remarkAttempted = false;
    private boolean addedToCart = false;
    private final List<String> actionHistory = new ArrayList<>();

    private WindowManager windowManager;
    private View overlayView;
    private TextView overlayStatusText;
    private TextView overlayStopBtn;
    private View cursorView;
    private WindowManager.LayoutParams cursorLp;

    private static final List<String> PAYMENT_DANGER_WORDS = Arrays.asList(
            "确认支付", "立即支付", "去支付", "免密支付", "微信支付", "支付宝付款",
            "确认付款", "立即付款", "输入密码", "指纹支付", "刷脸支付", "开通会员",
            "立即开通", "月付开通", "先享后付", "极速支付"
    );

    private static final List<String> POPUP_DISMISS_WORDS = Arrays.asList(
            "跳过", "暂不", "以后再说", "我知道了", "不了", "残忍拒绝", "关闭广告", "暂不开启", "下次再说"
    );

    private static final Set<String> DELIVERY_PACKAGES = new HashSet<>(Arrays.asList(
            "com.sankuai.meituan.takeoutnew",
            "com.sankuai.meituan",
            "me.ele",
            "com.taobao.taobao",
            "com.jingdong.app.mall",
            "com.wudaokou.hippo",
            "com.yaya.zone"
    ));

    public static boolean isServiceConnected() {
        return instance != null;
    }

    public static boolean isTaskRunning() {
        return instance != null && instance.running;
    }

    public static String getCurrentStatusMessage() {
        if (instance == null) return "无障碍服务未开启";
        if (!instance.running) return "无障碍引擎就绪";
        return "正在执行第 " + instance.stepCount + " 步 (" + instance.stage.name() + ")";
    }

    public static boolean startTask(OrderTask task) {
        FoodOrderAccessibilityService svc = instance;
        if (svc == null || task == null) return false;
        svc.beginTaskInternal(task);
        return true;
    }

    public static void stopTask(String reason) {
        FoodOrderAccessibilityService svc = instance;
        if (svc != null) {
            svc.finishTaskInternal(reason, false);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        Log.i(TAG, "DaShui Takeout Accessibility Service connected.");
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Driven cleanly by bounded mainHandler step loop while running
    }

    @Override
    public void onInterrupt() {
        finishTaskInternal("系统中断了自动点单", false);
    }

    @Override
    public void onDestroy() {
        finishTaskInternal("服务已停止", false);
        removeOverlay();
        if (instance == this) instance = null;
        executor.shutdownNow();
        super.onDestroy();
    }

    private void beginTaskInternal(OrderTask task) {
        mainHandler.post(() -> {
            mainHandler.removeCallbacksAndMessages(null);
            currentTask = task;
            running = true;
            stepInFlight = false;
            stage = Stage.WAIT_APP;
            stepCount = 0;
            enteredChannel = false;
            remarkAttempted = false;
            addedToCart = false;
            actionHistory.clear();

            showOrUpdateOverlay("🌙 大睡 Agent 已接管：正在进入" + task.platformName + "...", false);
            scheduleNextTick(1500);
        });
    }

    private void finishTaskInternal(String message, boolean success) {
        mainHandler.post(() -> {
            running = false;
            stepInFlight = false;
            stage = Stage.DONE;
            mainHandler.removeCallbacksAndMessages(null);
            if (overlayView != null) {
                showOrUpdateOverlay(message, success);
                // Keep final safety banner visible briefly so user sees checkout handoff
                mainHandler.postDelayed(this::removeOverlay, success ? 9000 : 2800);
            }
        });
    }

    private void scheduleNextTick(long delayMs) {
        if (!running) return;
        mainHandler.removeCallbacks(tickRunnable);
        mainHandler.postDelayed(tickRunnable, delayMs);
    }

    private final Runnable tickRunnable = () -> {
        if (!running || stepInFlight || currentTask == null) return;
        stepCount++;
        if (stepCount > maxSteps) {
            finishTaskInternal("⏹ 已达最大步数，交还给你手动确认！", false);
            return;
        }
        executeOneStep();
    };

    private AccessibilityNodeInfo findTargetAppRoot() {
        List<android.view.accessibility.AccessibilityWindowInfo> windows = getWindows();
        AccessibilityNodeInfo fallbackAppRoot = null;
        if (windows != null) {
            for (android.view.accessibility.AccessibilityWindowInfo win : windows) {
                if (win == null) continue;
                if (win.getType() != android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                AccessibilityNodeInfo r = win.getRoot();
                if (r == null) continue;
                String pkg = r.getPackageName() != null ? r.getPackageName().toString() : "";
                if (currentTask != null && pkg.equals(currentTask.targetPackage)) {
                    return r;
                }
                if (DELIVERY_PACKAGES.contains(pkg)) {
                    fallbackAppRoot = r;
                }
            }
        }
        if (fallbackAppRoot != null) return fallbackAppRoot;
        AccessibilityNodeInfo active = getRootInActiveWindow();
        if (active != null) {
            String pkg = active.getPackageName() != null ? active.getPackageName().toString() : "";
            if (!pkg.equals(getPackageName())) return active;
        }
        return null;
    }

    private void executeOneStep() {
        AccessibilityNodeInfo root = findTargetAppRoot();
        if (root == null) {
            updateOverlayText("⏳ 等待" + currentTask.platformName + "打开... (" + stepCount + "/" + maxSteps + ")");
            scheduleNextTick(1400);
            return;
        }

        String activePkg = root.getPackageName() != null ? root.getPackageName().toString() : "";
        if (!DELIVERY_PACKAGES.contains(activePkg) && !activePkg.equals(currentTask.targetPackage)) {
            if (stage == Stage.WAIT_APP && stepCount <= 6) {
                updateOverlayText("🛵 正在等待" + currentTask.platformName + "进入前台...");
                scheduleNextTick(1400);
                return;
            }
        }

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;
        int screenH = dm.heightPixels;

        List<NodeItem> nodes = collectVisibleNodes(root, screenW, screenH);
        if (nodes.isEmpty()) {
            scheduleNextTick(1400);
            return;
        }

        // 1. HARD SAFETY GUARD: Detect Checkout / Payment Page FIRST!
        if (isCheckoutOrPaymentScreen(nodes)) {
            // Try filling Big-Sleep anti-reflux remark once before stopping
            if (!remarkAttempted && currentTask.orderNote != null && !currentTask.orderNote.isEmpty()) {
                NodeItem remarkEntry = findNodeByKeywords(nodes, Arrays.asList("订单备注", "口味、偏好", "口味偏好", "备注"));
                if (remarkEntry != null) {
                    remarkAttempted = true;
                    stage = Stage.FILL_REMARK;
                    updateOverlayText("📋 已到结算页，尝试自动填写大睡防坑备注...");
                    tapNode(remarkEntry);
                    scheduleNextTick(1800);
                    return;
                }
            }
            finishTaskInternal("✅ 已到达结算页！大睡 Agent 已安全停手，请核对红包并亲自付款 🌙", true);
            return;
        }

        // Handle inside remark editing sub-page
        if (stage == Stage.FILL_REMARK) {
            NodeItem remarkBox = findEditableNode(nodes);
            if (remarkBox != null) {
                inputTextIntoNode(remarkBox, currentTask.orderNote);
                NodeItem doneBtn = findNodeByKeywords(nodes, Arrays.asList("完成", "确定", "保存"));
                if (doneBtn != null) {
                    tapNode(doneBtn);
                } else {
                    performGlobalAction(GLOBAL_ACTION_BACK);
                }
                stage = Stage.GO_CHECKOUT;
                updateOverlayText("✅ 已填入「少油少盐」备注，返回结算页...");
                scheduleNextTick(1800);
                return;
            }
        }

        // 2. Dismiss intrusive promo popups safely
        NodeItem dismissBtn = findSafePopupDismiss(nodes);
        if (dismissBtn != null) {
            updateOverlayText("🧹 自动关掉弹窗广告，继续点单...");
            tapNode(dismissBtn);
            scheduleNextTick(1300);
            return;
        }

        // 3. If user configured an AI Model API Key, use real LLM Screen Planner!
        if (currentTask.useLlm()) {
            stepInFlight = true;
            updateOverlayText("🧠 AI 正在看屏决策第 " + stepCount + " 步...");
            final List<NodeItem> snapshot = nodes;
            executor.execute(() -> {
                try {
                    JSONObject plan = askLlmNextAction(currentTask, snapshot, actionHistory, screenW, screenH);
                    mainHandler.post(() -> {
                        stepInFlight = false;
                        if (!running) return;
                        applyLlmDecision(plan, snapshot, screenW, screenH);
                    });
                } catch (Exception e) {
                    Log.w(TAG, "LLM decision failed, falling back to local state machine: " + e.getMessage());
                    mainHandler.post(() -> {
                        stepInFlight = false;
                        if (!running) return;
                        runDeterministicStep(snapshot, activePkg, screenW, screenH);
                    });
                }
            });
            return;
        }

        // 4. Built-in Zero-Key Smart State Machine
        runDeterministicStep(nodes, activePkg, screenW, screenH);
    }

    private void runDeterministicStep(List<NodeItem> nodes, String activePkg, int screenW, int screenH) {
        if (stage == Stage.WAIT_APP) {
            stage = Stage.FIND_SEARCH;
        }

        // If inside a super-app home (Meituan main / Taobao / JD), enter 外卖/闪购/秒送 ONCE only!
        if (stage == Stage.FIND_SEARCH) {
            if (!enteredChannel) {
                boolean alreadyInDelivery = findNodeByKeywords(nodes, Arrays.asList("自营秒送", "美食", "超市秒送", "甜点饮品", "起送")) != null;
                if (alreadyInDelivery) {
                    enteredChannel = true;
                } else if ("com.sankuai.meituan".equals(activePkg)) {
                    NodeItem waimaiTab = findExactOrPrefixNode(nodes, Arrays.asList("外卖", "美团外卖"));
                    if (waimaiTab != null && waimaiTab.bounds.top < (int) (screenH * 0.55)) {
                        enteredChannel = true;
                        updateOverlayText("🛵 进入美团「外卖」频道...");
                        tapNode(waimaiTab);
                        scheduleNextTick(2000);
                        return;
                    }
                } else if ("com.taobao.taobao".equals(activePkg)) {
                    NodeItem shangou = findExactOrPrefixNode(nodes, Arrays.asList("闪购", "淘宝闪购", "饿了么", "外卖"));
                    if (shangou != null && shangou.bounds.top < (int) (screenH * 0.55)) {
                        enteredChannel = true;
                        updateOverlayText("🛵 进入淘宝闪购/外卖频道...");
                        tapNode(shangou);
                        scheduleNextTick(2000);
                        return;
                    }
                } else if ("com.jingdong.app.mall".equals(activePkg)) {
                    NodeItem miaosong = findExactOrPrefixNode(nodes, Arrays.asList("秒送", "京东秒送", "品质外卖", "外卖"));
                    if (miaosong != null && miaosong.bounds.top < (int) (screenH * 0.55)) {
                        enteredChannel = true;
                        updateOverlayText("🛵 进入京东秒送/外卖频道...");
                        tapNode(miaosong);
                        scheduleNextTick(2000);
                        return;
                    }
                }
            }

            // Look for editable search box already open
            NodeItem edit = findEditableNode(nodes);
            if (edit != null && edit.bounds.top < (int) (screenH * 0.30)) {
                stage = Stage.TYPE_QUERY;
            } else {
                // Find search trigger bar near top of screen
                NodeItem searchTrigger = findTopSearchTrigger(nodes, screenH);
                if (searchTrigger != null) {
                    updateOverlayText("🔍 打开顶部搜索栏...");
                    tapNode(searchTrigger);
                    stage = Stage.TYPE_QUERY;
                    scheduleNextTick(1700);
                    return;
                }
                // Universal fallback: tap left of the top '搜索' button on the exact same row!
                NodeItem rightSearchBtn = findSearchSubmitButton(nodes, screenH);
                if (rightSearchBtn != null) {
                    float tapX = screenW * 0.38f;
                    float tapY = rightSearchBtn.bounds.centerY();
                    updateOverlayText("🔍 点击搜索输入框...");
                    showVisualCursor(tapX, tapY);
                    mainHandler.postDelayed(() -> {
                        if (running) performGestureTap(tapX, tapY);
                    }, 220);
                    stage = Stage.TYPE_QUERY;
                    scheduleNextTick(1800);
                    return;
                }
            }
        }

        if (stage == Stage.TYPE_QUERY) {
            NodeItem edit = findEditableNode(nodes);
            if (edit != null) {
                updateOverlayText("⌨️ 输入搜索词：「" + currentTask.keyword + "」");
                inputTextIntoNode(edit, currentTask.keyword);
                // Find Search submit button
                NodeItem searchBtn = findSearchSubmitButton(nodes, screenH);
                mainHandler.postDelayed(() -> {
                    if (!running) return;
                    if (searchBtn != null) {
                        tapNode(searchBtn);
                    } else {
                        // Tap keyboard search area bottom-right fallback
                        performGestureTap(screenW * 0.90f, screenH * 0.94f);
                    }
                    stage = Stage.PICK_STORE;
                    scheduleNextTick(2400);
                }, 650);
                return;
            } else {
                // Fallback tap search bar again
                NodeItem trigger = findTopSearchTrigger(nodes, screenH);
                if (trigger != null) {
                    tapNode(trigger);
                }
                scheduleNextTick(1600);
                return;
            }
        }

        if (stage == Stage.PICK_STORE) {
            // Check if we already entered a store page (has 去结算 or 选规格 or 店铺评价)
            if (hasStoreIndicators(nodes)) {
                stage = Stage.ADD_DISH;
            } else {
                NodeItem storeNode = findBestStoreResult(nodes, screenH);
                if (storeNode != null) {
                    updateOverlayText("🏪 进入高分门店：「" + trimLabel(storeNode.label(), 12) + "」");
                    tapNode(storeNode);
                    stage = Stage.ADD_DISH;
                    scheduleNextTick(2500);
                    return;
                }
                updateOverlayText("📜 浏览附近高分清淡门店...");
                performScrollDown(screenW, screenH);
                scheduleNextTick(1900);
                return;
            }
        }

        if (stage == Stage.ADD_DISH || stage == Stage.GO_CHECKOUT) {
            // If spec dialog popped up, pick gentle option & confirm add to cart
            NodeItem confirmCart = findExactOrPrefixNode(nodes, Arrays.asList("加入购物车", "选好了", "确定加入"));
            if (confirmCart != null && !isPaymentDangerText(confirmCart.label())) {
                NodeItem mildOption = findNodeByKeywords(nodes, Arrays.asList("清汤", "不辣", "免辣", "微辣", "少油", "标准"));
                if (mildOption != null && mildOption.bounds.top > (int) (screenH * 0.25) && mildOption.bounds.bottom < (int) (screenH * 0.82)) {
                    tapNode(mildOption);
                }
                updateOverlayText("🛒 选定清淡规格，加入购物车...");
                mainHandler.postDelayed(() -> {
                    if (!running) return;
                    tapNode(confirmCart);
                    addedToCart = true;
                    stage = Stage.GO_CHECKOUT;
                    scheduleNextTick(1800);
                }, 400);
                return;
            }

            // If we already added a dish, click 去结算!
            NodeItem checkoutBtn = findExactOrPrefixNode(nodes, Arrays.asList("去结算", "去下单", "立即结算", "选好了"));
            if (checkoutBtn != null && addedToCart && !isPaymentDangerText(checkoutBtn.label())) {
                updateOverlayText("🧾 正在进入结算页（付款前会自动停手）...");
                tapNode(checkoutBtn);
                scheduleNextTick(2200);
                return;
            }

            // Otherwise find an add button (+) or 选规格 on a dish row
            NodeItem addBtn = findAddDishButton(nodes, screenH);
            if (addBtn != null) {
                updateOverlayText("🍲 挑中清淡餐品，正在加入购物车...");
                tapNode(addBtn);
                addedToCart = true;
                stage = Stage.GO_CHECKOUT;
                scheduleNextTick(1900);
                return;
            }

            // If 去结算 already active even if we didn't detect add
            if (checkoutBtn != null && !isPaymentDangerText(checkoutBtn.label())) {
                updateOverlayText("🧾 检测到购物车已有餐品，前往结算页...");
                tapNode(checkoutBtn);
                scheduleNextTick(2200);
                return;
            }

            updateOverlayText("📜 向下翻看门店健康菜品...");
            performScrollDown(screenW, screenH);
            scheduleNextTick(1800);
        }
    }

    private JSONObject askLlmNextAction(OrderTask task, List<NodeItem> nodes, List<String> history, int w, int h) throws Exception {
        StringBuilder uiDump = new StringBuilder();
        int limit = Math.min(nodes.size(), 65);
        for (int i = 0; i < limit; i++) {
            NodeItem n = nodes.get(i);
            String shortId = (n.resId != null && n.resId.contains("/"))
                    ? n.resId.substring(n.resId.lastIndexOf('/') + 1)
                    : "";
            uiDump.append("[").append(n.id).append("] ")
                    .append(n.label().replace("\n", " "))
                    .append(shortId.isEmpty() ? "" : " id=" + shortId)
                    .append(n.editable ? " [输入框]" : "")
                    .append(n.clickable ? " [可点]" : "")
                    .append(" (").append(n.bounds.centerX()).append(",").append(n.bounds.centerY()).append(")\n");
        }

        String sysPrompt = "你是「大睡食堂」安卓手机自动点外卖 Agent。你要根据当前外卖 App 屏幕控件列表，一步步帮用户：搜索菜品 -> 挑一家靠谱清淡的店 -> 选符合预算和「大睡理论（少油不辣易消化）」的主菜加购物车 -> 点「去结算」到达结算页。\n"
                + "【铁律】绝不能点击任何「确认支付/立即支付/微信支付/支付宝/免密/输密码/开通会员」按钮！一旦已到结算页或提交订单页，立即返回 action=done。\n"
                + "只输出严格 JSON，不要 markdown：\n"
                + "{\"action\":\"click|input|scroll_down|back|done\",\"nodeId\":数字或-1,\"text\":\"仅input时填写\",\"reason\":\"15字以内中文进度播报\"}";

        String userMsg = "目标平台：" + task.platformName + "\n"
                + "想吃的关键词：" + task.keyword + "（" + task.dishName + "）\n"
                + "预算上限：¥" + task.budget + "\n"
                + "防坑备注：" + task.orderNote + "\n"
                + "屏幕尺寸：" + w + "x" + h + "\n"
                + "已执行历史：" + String.join(" -> ", history) + "\n\n"
                + "当前屏幕可见控件：\n" + uiDump;

        String baseUrl = task.aiBaseUrl.trim().replaceAll("/+$", "");
        String endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : baseUrl + "/chat/completions";

        JSONObject reqBody = new JSONObject();
        reqBody.put("model", task.aiModel);
        reqBody.put("temperature", 0.2);
        JSONArray msgs = new JSONArray();
        msgs.put(new JSONObject().put("role", "system").put("content", sysPrompt));
        msgs.put(new JSONObject().put("role", "user").put("content", userMsg));
        reqBody.put("messages", msgs);

        HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(35000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Authorization", "Bearer " + task.aiApiKey.trim());

        try (OutputStream os = conn.getOutputStream()) {
            os.write(reqBody.toString().getBytes(StandardCharsets.UTF_8));
        }

        int code = conn.getResponseCode();
        BufferedReader br = new BufferedReader(new InputStreamReader(
                code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream(),
                StandardCharsets.UTF_8));
        StringBuilder resp = new StringBuilder();
        String line;
        while ((line = br.readLine()) != null) resp.append(line);
        br.close();

        if (code < 200 || code >= 300) {
            throw new RuntimeException("HTTP " + code);
        }

        JSONObject parsed = new JSONObject(resp.toString());
        JSONObject msgObj = parsed.getJSONArray("choices").getJSONObject(0).getJSONObject("message");
        String content = msgObj.optString("content", "");
        if (content.trim().isEmpty()) {
            content = msgObj.optString("reasoning_content", "");
        }
        int s = content.indexOf('{');
        int e = content.lastIndexOf('}');
        if (s < 0 || e <= s) throw new RuntimeException("No JSON in LLM output");
        return new JSONObject(content.substring(s, e + 1));
    }

    private void applyLlmDecision(JSONObject plan, List<NodeItem> nodes, int screenW, int screenH) {
        String action = plan.optString("action", "");
        int nodeId = plan.optInt("nodeId", -1);
        String text = plan.optString("text", "");
        String reason = plan.optString("reason", "执行中...");

        actionHistory.add(action + ":" + reason);
        if (actionHistory.size() > 8) actionHistory.remove(0);

        if ("done".equals(action)) {
            finishTaskInternal("✅ " + reason + "（付款留给你亲自确认 🌙）", true);
            return;
        }
        if ("back".equals(action)) {
            updateOverlayText("↩️ " + reason);
            performGlobalAction(GLOBAL_ACTION_BACK);
            scheduleNextTick(1700);
            return;
        }
        if ("scroll_down".equals(action)) {
            updateOverlayText("📜 " + reason);
            performScrollDown(screenW, screenH);
            scheduleNextTick(1800);
            return;
        }

        NodeItem target = null;
        for (NodeItem n : nodes) {
            if (n.id == nodeId) {
                target = n;
                break;
            }
        }
        if (target == null) {
            scheduleNextTick(1500);
            return;
        }
        // Double-check hard payment safety wall even on LLM decisions!
        if (isPaymentDangerText(target.label())) {
            finishTaskInternal("🛡️ 拦截到支付按钮，大睡 Agent 已安全停手，请亲自付款！", true);
            return;
        }

        if ("input".equals(action)) {
            updateOverlayText("⌨️ " + reason);
            inputTextIntoNode(target, text);
            scheduleNextTick(1600);
            return;
        }
        if ("click".equals(action)) {
            updateOverlayText("👆 " + reason);
            tapNode(target);
            scheduleNextTick(2000);
            return;
        }
        scheduleNextTick(1500);
    }

    private List<NodeItem> collectVisibleNodes(AccessibilityNodeInfo root, int screenW, int screenH) {
        List<NodeItem> result = new ArrayList<>();
        traverseNodes(root, result, screenW, screenH, 0);
        return result;
    }

    private void traverseNodes(AccessibilityNodeInfo node, List<NodeItem> out, int screenW, int screenH, int depth) {
        if (node == null || depth > 28 || out.size() >= 180) return;
        if (!node.isVisibleToUser()) return;

        Rect r = new Rect();
        node.getBoundsInScreen(r);
        if (r.width() > 6 && r.height() > 6 && r.right > 0 && r.bottom > 0 && r.left < screenW && r.top < screenH) {
            String text = node.getText() != null ? node.getText().toString().trim() : "";
            String desc = node.getContentDescription() != null ? node.getContentDescription().toString().trim() : "";
            String resId = node.getViewIdResourceName() != null ? node.getViewIdResourceName() : "";
            String cls = node.getClassName() != null ? node.getClassName().toString() : "";
            boolean editable = node.isEditable() || cls.endsWith("EditText");
            boolean clickable = node.isClickable();

            if (!text.isEmpty() || !desc.isEmpty() || editable || resId.contains("search")) {
                NodeItem item = new NodeItem();
                item.id = out.size();
                item.node = node;
                item.text = text;
                item.desc = desc;
                item.resId = resId;
                item.cls = cls;
                item.clickable = clickable;
                item.editable = editable;
                item.bounds = r;
                out.add(item);
            }
        }

        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            traverseNodes(node.getChild(i), out, screenW, screenH, depth + 1);
        }
    }

    private boolean isPaymentDangerText(String s) {
        if (s == null || s.isEmpty()) return false;
        for (String w : PAYMENT_DANGER_WORDS) {
            if (s.contains(w)) return true;
        }
        return false;
    }

    private boolean isCheckoutOrPaymentScreen(List<NodeItem> nodes) {
        int hits = 0;
        for (NodeItem n : nodes) {
            String l = n.label();
            if (l.isEmpty()) continue;
            if (isPaymentDangerText(l)) return true;
            if (l.contains("提交订单") || l.equals("确认订单") || l.contains("订单备注")
                    || l.contains("送达时间") || l.contains("实付") || l.contains("餐具数量")) {
                hits++;
            }
        }
        return hits >= 2;
    }

    private NodeItem findSafePopupDismiss(List<NodeItem> nodes) {
        for (NodeItem n : nodes) {
            String l = n.label();
            if (l.isEmpty() || l.length() > 8) continue;
            for (String w : POPUP_DISMISS_WORDS) {
                if (l.equals(w)) return n;
            }
        }
        return null;
    }

    private NodeItem findNodeByKeywords(List<NodeItem> nodes, List<String> keywords) {
        for (String kw : keywords) {
            for (NodeItem n : nodes) {
                if (n.label().contains(kw)) return n;
            }
        }
        return null;
    }

    private NodeItem findExactOrPrefixNode(List<NodeItem> nodes, List<String> keywords) {
        for (String kw : keywords) {
            for (NodeItem n : nodes) {
                String l = n.label();
                if (l.equals(kw) || (l.startsWith(kw) && l.length() <= kw.length() + 4)) return n;
            }
        }
        return null;
    }

    private NodeItem findEditableNode(List<NodeItem> nodes) {
        for (NodeItem n : nodes) {
            if (n.editable) return n;
        }
        return null;
    }

    private NodeItem findTopSearchTrigger(List<NodeItem> nodes, int screenH) {
        int maxTop = (int) (screenH * 0.25);
        // 1. Exact resource-id match for Meituan Waimai / Eleme / JD search bar input area (avoid right-side '搜索' submit button!)
        for (NodeItem n : nodes) {
            if (n.bounds.top > maxTop) continue;
            String id = n.resId != null ? n.resId.toLowerCase() : "";
            if ((id.contains("txt_search") || id.contains("search_word") || id.contains("homepage_search_icon")
                    || id.contains("search_bar") || id.contains("search_edit"))
                    && !id.contains("button_search")) {
                return n;
            }
        }
        // 2. Desc/text match excluding the small right-side '搜索' button
        for (NodeItem n : nodes) {
            if (n.bounds.top > maxTop) continue;
            String l = n.label();
            if (l.contains("搜索框") || l.contains("搜美食") || l.contains("搜商品") || l.contains("大家都在搜") || l.contains("想吃")) {
                return n;
            }
        }
        // 3. Wide search container bar in top 25%
        for (NodeItem n : nodes) {
            if (n.bounds.top > (int) (screenH * 0.06) && n.bounds.bottom < maxTop && n.bounds.width() > 400 && n.clickable) {
                return n;
            }
        }
        return null;
    }

    private NodeItem findSearchSubmitButton(List<NodeItem> nodes, int screenH) {
        int maxTop = (int) (screenH * 0.28);
        for (NodeItem n : nodes) {
            if (n.bounds.top > maxTop) continue;
            String l = n.label();
            if (l.equals("搜索") || l.equals("搜全部")) return n;
        }
        return null;
    }

    private boolean hasStoreIndicators(List<NodeItem> nodes) {
        for (NodeItem n : nodes) {
            String l = n.label();
            if (l.equals("点菜") || l.equals("点餐") || l.equals("去结算") || l.equals("选规格") || l.contains("起送")) {
                if (l.equals("点菜") || l.equals("点餐") || l.equals("选规格") || l.equals("去结算")) return true;
            }
        }
        return false;
    }

    private NodeItem findBestStoreResult(List<NodeItem> nodes, int screenH) {
        int minTop = (int) (screenH * 0.22);
        int maxBottom = (int) (screenH * 0.85);
        String kwCore = currentTask.keyword != null && currentTask.keyword.length() >= 2
                ? currentTask.keyword.substring(0, 2) : "";

        // Prefer store card mentioning keyword core
        if (!kwCore.isEmpty()) {
            for (NodeItem n : nodes) {
                if (n.bounds.top < minTop || n.bounds.bottom > maxBottom) continue;
                String l = n.label();
                if (l.length() >= 4 && l.length() <= 30 && l.contains(kwCore) && !l.contains("广告")) {
                    return n;
                }
            }
        }
        // Fallback: store rating or monthly sales row
        for (NodeItem n : nodes) {
            if (n.bounds.top < minTop || n.bounds.bottom > maxBottom) continue;
            String l = n.label();
            if ((l.contains("月售") || l.contains("分") && l.startsWith("4.")) && !l.contains("广告")) {
                return n;
            }
        }
        return null;
    }

    private NodeItem findAddDishButton(List<NodeItem> nodes, int screenH) {
        int minTop = (int) (screenH * 0.26);
        int maxBottom = (int) (screenH * 0.86);
        for (NodeItem n : nodes) {
            if (n.bounds.top < minTop || n.bounds.bottom > maxBottom) continue;
            String l = n.label();
            if (l.equals("选规格") || l.equals("+") || l.equals("＋") || l.contains("加入购物车") || l.equals("添加")) {
                return n;
            }
        }
        return null;
    }

    private void inputTextIntoNode(NodeItem item, String value) {
        if (item == null || item.node == null || value == null) return;
        tapNode(item);
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
        boolean ok = item.node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        if (!ok) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("dashui_input", value));
                    item.node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                    item.node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                }
            } catch (Exception ignored) {}
        }
    }

    private void tapNode(NodeItem item) {
        if (item == null) return;
        float cx = item.bounds.centerX();
        float cy = item.bounds.centerY();
        showVisualCursor(cx, cy);
        // Brief 220ms pause so user visually sees the glowing cursor lock onto target before clicking
        mainHandler.postDelayed(() -> {
            if (!running) return;
            AccessibilityNodeInfo cur = item.node;
            for (int depth = 0; cur != null && depth < 4; depth++) {
                if (cur.isClickable()) {
                    if (cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                        return;
                    }
                    break;
                }
                cur = cur.getParent();
            }
            performGestureTap(cx, cy);
        }, 220);
    }

    private void showVisualCursor(float x, float y) {
        if (windowManager == null) return;
        mainHandler.post(() -> {
            int size = dp(34);
            if (cursorView == null) {
                View v = new View(this);
                GradientDrawable ring = new GradientDrawable();
                ring.setShape(GradientDrawable.OVAL);
                ring.setColor(Color.parseColor("#554B7BF5"));
                ring.setStroke(dp(3), Color.parseColor("#EE4B7BF5"));
                v.setBackground(ring);

                cursorLp = new WindowManager.LayoutParams(
                        size, size,
                        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                        PixelFormat.TRANSLUCENT
                );
                cursorLp.gravity = Gravity.TOP | Gravity.START;
                cursorLp.x = Math.round(x - size / 2f);
                cursorLp.y = Math.round(y - size / 2f);
                try {
                    windowManager.addView(v, cursorLp);
                    cursorView = v;
                } catch (Exception ignored) {}
            } else if (cursorLp != null) {
                cursorLp.x = Math.round(x - size / 2f);
                cursorLp.y = Math.round(y - size / 2f);
                try {
                    windowManager.updateViewLayout(cursorView, cursorLp);
                } catch (Exception ignored) {}
            }
            if (cursorView != null) {
                cursorView.setScaleX(0.65f);
                cursorView.setScaleY(0.65f);
                cursorView.setAlpha(1f);
                cursorView.animate().scaleX(1.15f).scaleY(1.15f).setDuration(190).start();
            }
        });
    }

    private void performGestureTap(float x, float y) {
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription gd = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(p, 0, 60))
                .build();
        dispatchGesture(gd, null, null);
    }

    private void performScrollDown(int screenW, int screenH) {
        Path p = new Path();
        float x = screenW * 0.5f;
        p.moveTo(x, screenH * 0.72f);
        p.lineTo(x, screenH * 0.30f);
        GestureDescription gd = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(p, 0, 320))
                .build();
        dispatchGesture(gd, null, null);
    }

    private String trimLabel(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "…";
    }

    // --- Floating Accessibility Overlay Pill (no SYSTEM_ALERT_WINDOW needed!) ---
    private void showOrUpdateOverlay(String text, boolean successStyle) {
        if (windowManager == null) return;
        if (overlayView == null) {
            LinearLayout container = new LinearLayout(this);
            container.setOrientation(LinearLayout.HORIZONTAL);
            container.setGravity(Gravity.CENTER_VERTICAL);
            int padH = dp(14);
            int padV = dp(9);
            container.setPadding(padH, padV, padH, padV);

            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(99));
            bg.setColor(Color.parseColor("#EA1E2436"));
            bg.setStroke(dp(1), Color.parseColor("#88F4C97A"));
            container.setBackground(bg);

            overlayStatusText = new TextView(this);
            overlayStatusText.setTextColor(Color.parseColor("#FAF6F0"));
            overlayStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            overlayStatusText.setMaxLines(2);
            LinearLayout.LayoutParams textLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            textLp.setMarginEnd(dp(10));
            container.addView(overlayStatusText, textLp);

            overlayStopBtn = new TextView(this);
            overlayStopBtn.setText("⏹ 停止");
            overlayStopBtn.setTextColor(Color.WHITE);
            overlayStopBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            overlayStopBtn.setPadding(dp(10), dp(5), dp(10), dp(5));
            GradientDrawable stopBg = new GradientDrawable();
            stopBg.setCornerRadius(dp(99));
            stopBg.setColor(Color.parseColor("#D95D39"));
            overlayStopBtn.setBackground(stopBg);
            overlayStopBtn.setOnClickListener(v -> finishTaskInternal("⏹ 你已手动接管屏幕", false));
            container.addView(overlayStopBtn);

            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
            );
            lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            lp.y = dp(76);
            lp.horizontalMargin = 0.04f;

            try {
                windowManager.addView(container, lp);
                overlayView = container;
            } catch (Exception e) {
                Log.w(TAG, "Unable to attach accessibility overlay: " + e.getMessage());
            }
        }

        if (overlayStatusText != null) {
            overlayStatusText.setText(text);
        }
        if (overlayView != null && successStyle) {
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(99));
            bg.setColor(Color.parseColor("#EE2E6B47"));
            bg.setStroke(dp(1), Color.parseColor("#AAE8F5E9"));
            overlayView.setBackground(bg);
            if (overlayStopBtn != null) overlayStopBtn.setText("知道了");
        }
    }

    private void updateOverlayText(String text) {
        mainHandler.post(() -> {
            if (overlayStatusText != null) overlayStatusText.setText(text);
        });
    }

    private void removeOverlay() {
        if (cursorView != null && windowManager != null) {
            try {
                windowManager.removeView(cursorView);
            } catch (Exception ignored) {}
            cursorView = null;
            cursorLp = null;
        }
        if (overlayView != null && windowManager != null) {
            try {
                windowManager.removeView(overlayView);
            } catch (Exception ignored) {}
            overlayView = null;
            overlayStatusText = null;
            overlayStopBtn = null;
        }
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }
}
