import { BIG_THEORY_QUOTES, SAMPLE_IMPORT_TEXTS } from './data.js';
import {
  loadState,
  saveState,
  getTodayKey,
  getWeekDates,
  ensureTodayLog,
  computeSleepStreak,
  exportRecipesAsMarkdown,
  resetToDefaultState,
} from './storage.js';
import { computeCircadianPlan } from './rhythm.js';
import { buildGroceryList, formatAmount, formatGroceryForWeChat, normalizeIngredientName } from './grocery.js';
import {
  parseRecipeInput,
  generateFridgeRecipe,
  rewriteRecipe,
  REWRITE_MODES,
} from './ai-engine.js';
import {
  DELIVERY_PLATFORMS,
  GROCERY_PLATFORMS,
  runLocalFoodAgent,
} from './delivery-agent.js';
import {
  renderDailyReportPoster,
  renderRecipeCardPoster,
} from './poster.js';
import {
  hapticTap,
  isNativeApp,
  syncNativeStatusBar,
  scheduleDailyBigSleepReminders,
  openExternalDeliveryApp,
  sharePosterCanvas,
  getTakeoutAgentStatus,
  openTakeoutAccessibilitySettings,
  startNativeAutoOrder,
} from './native-bridge.js';

let state = loadState();
let activeTab = 'today';
let activeTag = 'all';
let searchQuery = '';
let importMode = 'text';
let importImageDataUrl = null;
let posterType = 'daily';
let posterRecipeId = state.recipes[0]?.id || '';
let activeDetailRecipeId = null;
let activeDetailServings = 2;
let pickerTarget = null;

// Conversational Agent messages (DSH-Go style)
let chatMessages = [];
let petTapTimestamps = [];
let petBubbleAction = 'water';

// Cook Mode state
let cookRecipe = null;
let cookStepIndex = 0;
let cookTimerIntervals = [];
let wakeLock = null;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// --- Capybara Pet Controller (DSH-Go Inspired Interactive Pet) ---
function setPetMood(mood, bubbleText, action = null) {
  const pet = $('#capy-pet');
  const zzz = $('#pet-zzz');
  const hearts = $('#pet-hearts');
  const bubble = $('#pet-bubble-text');
  if (!pet) return;

  pet.classList.remove('happy', 'busy');
  zzz?.classList.toggle('hidden', mood !== 'idle');
  hearts?.classList.add('hidden');

  if (mood === 'happy') {
    pet.classList.add('happy');
    hearts?.classList.remove('hidden');
    setTimeout(() => {
      pet.classList.remove('happy');
      hearts?.classList.add('hidden');
      zzz?.classList.remove('hidden');
    }, 1500);
  } else if (mood === 'busy') {
    pet.classList.add('busy');
  }

  if (bubble && bubbleText) {
    bubble.textContent = bubbleText;
  }
  if (action !== null) {
    petBubbleAction = action;
  }
}

function getTodayStats() {
  const log = ensureTodayLog(state);
  const todayKey = getTodayKey();
  const plan = state.mealPlan[todayKey] || {};
  const recipeMap = new Map(state.recipes.map((r) => [r.id, r]));

  let mealVeggie = 0;
  let mealProtein = 0;
  for (const slot of ['lunch', 'dinner']) {
    const r = recipeMap.get(plan[slot]);
    if (r) {
      mealVeggie += Math.round((r.veggieGrams || 0) / Math.max(1, r.servings || 1));
      mealProtein += Math.round((r.proteinGrams || 0) / Math.max(1, r.servings || 1));
    }
  }

  return {
    waterMl: log.waterMl || 0,
    veggieG: mealVeggie + (log.extraVeggieG || 0),
    proteinG: mealProtein + (log.extraProteinG || 0),
    dinnerDone: Boolean(log.dinnerDone),
    sleepReady: Boolean(log.sleepReady),
    todayLunch: recipeMap.get(plan.lunch) || null,
    todayDinner: recipeMap.get(plan.dinner) || null,
  };
}

function applyTheme() {
  let theme = state.settings.theme || 'auto';
  if (theme === 'auto') {
    const h = new Date().getHours();
    theme = h >= 21 || h < 6 ? 'dark' : 'light';
  }
  const accent = state.settings.accent || 'terracotta';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', accent);
  $$('[data-accent]').forEach((b) => b.classList.toggle('active', b.dataset.accent === accent));
  syncNativeStatusBar(theme);
}

function setAccent(accent) {
  state.settings.accent = accent;
  saveState(state);
  applyTheme();
  hapticTap('Light');
  showToast('🎨 已切换主题配色');
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  state.settings.theme = cur === 'dark' ? 'light' : 'dark';
  saveState(state);
  applyTheme();
  hapticTap('Light');
  showToast(state.settings.theme === 'dark' ? '🌙 已切到深夜大睡护眼模式' : '☀️ 已切到清爽浅色模式');
}

function openDrawer() {
  $('#app-drawer')?.classList.add('open');
  $('#drawer-backdrop')?.classList.remove('hidden');
}

function closeDrawer() {
  $('#app-drawer')?.classList.remove('open');
  $('#drawer-backdrop')?.classList.add('hidden');
}

const TAB_TITLES = {
  today: '大睡食堂',
  recipes: '私房菜谱库',
  plan: '一周排菜',
  grocery: '智能买菜清单',
  studio: '海报与设置',
};

function switchTab(tab) {
  activeTab = tab;
  closeDrawer();
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const titleEl = $('#topbar-title');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab] || '大睡食堂';

  if (tab === 'today') renderToday();
  if (tab === 'recipes') renderRecipes();
  if (tab === 'plan') renderWeekPlan();
  if (tab === 'grocery') renderGrocery();
  if (tab === 'studio') renderStudio();
}

function updateNavBadges() {
  const rc = $('#nav-recipe-count');
  if (rc) rc.textContent = String(state.recipes.length);
  const weekKeys = getWeekDates().map((d) => d.key);
  const g = buildGroceryList(state, weekKeys);
  const gc = $('#nav-grocery-count');
  if (gc) gc.textContent = String(Math.max(0, g.totalToBuy - g.checkedCount));
}

function renderToday() {
  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const streak = computeSleepStreak(state);

  const waterGoal = state.settings.waterGoalMl || 2000;
  const veggieGoal = state.settings.veggieGoalG || 400;
  const proteinGoal = state.settings.proteinGoalG || 70;

  // Topbar live compact status (DSH-Go signature subtitle)
  $('#topbar-status-line').textContent = `🌙 ${state.settings.bedtime}大睡 · 💧${stats.waterMl}/${waterGoal}ml · 🥬${stats.veggieG}g`;

  // Hero & Rhythm Mini Strip
  $('#hero-phase-badge').textContent = `🌙 ${rhythm.badge}`;
  $('#hero-headline').textContent = rhythm.headline;

  const keyMilestones = [rhythm.milestones[0], rhythm.milestones[1], rhythm.milestones[2], rhythm.milestones[4]];
  $('#rhythm-mini-dots').innerHTML = keyMilestones
    .map(
      (m) => `
      <div class="rm-dot ${m.highlight ? 'highlight' : ''} ${m.passed ? 'passed' : ''}">
        <b>${esc(m.time)}</b>
        <span>${esc(m.label.replace('晚饭放下筷子', '晚饭封筷').replace('正式进入大睡', '正式大睡').replace('咖啡/浓茶停杯', '停咖啡因').replace('最晚开火做饭', '最晚开火'))}</span>
      </div>`
    )
    .join('');

  // Compact 4 vitals
  $('#vital-water').textContent = `${stats.waterMl}ml`;
  $('#vital-veggie').textContent = `${stats.veggieG}g`;
  $('#vital-protein').textContent = `${stats.proteinG}g`;
  $('#vital-sleep').textContent = `连签 ${Math.max(1, streak)}天`;
  $('#vital-sleep-sub').textContent = stats.sleepReady ? '已断电大睡' : stats.dinnerDone ? '已封筷待睡' : '点我封筷';

  // Full Rhythm Sheet sync
  $('#bedtime-input').value = state.settings.bedtime || '23:00';
  $('#milestone-strip').innerHTML = rhythm.milestones
    .map(
      (m) => `
      <div class="milestone-item ${m.highlight ? 'highlight' : ''} ${m.passed ? 'passed' : ''}">
        <div class="ms-time">${esc(m.time)}</div>
        <div class="ms-label">${esc(m.label)}</div>
        <div class="ms-detail">${esc(m.detail)}</div>
      </div>`
    )
    .join('');

  const waterPct = Math.min(100, Math.round((stats.waterMl / waterGoal) * 100));
  const veggiePct = Math.min(100, Math.round((stats.veggieG / veggieGoal) * 100));
  const proteinPct = Math.min(100, Math.round((stats.proteinG / proteinGoal) * 100));
  $('#stat-water-text').textContent = `${stats.waterMl} / ${waterGoal} ml`;
  $('#bar-water').style.width = `${waterPct}%`;
  $('#stat-veggie-text').textContent = `${stats.veggieG} / ${veggieGoal} g`;
  $('#bar-veggie').style.width = `${veggiePct}%`;
  $('#stat-protein-text').textContent = `${stats.proteinG} / ${proteinGoal} g`;
  $('#bar-protein').style.width = `${proteinPct}%`;

  $('#btn-checkin-dinner').textContent = stats.dinnerDone ? '✅ 今日已封筷' : '🥢 已放下筷子';
  $('#btn-checkin-sleep').textContent = stats.sleepReady ? '✅ 已进入大睡' : '💤 准备断电大睡';

  // Default pet bubble hint when no messages yet
  if (!chatMessages.length) {
    if (stats.waterMl < waterGoal) {
      setPetMood('idle', `💧 今日大水还差 ${waterGoal - stats.waterMl}ml，点我 +250ml`, 'water');
    } else if (rhythm.minsToDinnerCutoff <= 60 && rhythm.minsToDinnerCutoff > 0) {
      setPetMood('idle', '🛵 临近晚饭封筷线！点我帮你一键挑外卖', 'takeout');
    } else {
      setPetMood('idle', '🌙 电脑负责 Coding，我陪你吃好睡大觉~', 'quote');
    }
  }

  $('#dsh-hero').classList.toggle('minimized', chatMessages.length > 0);
  renderChatStream();
  updateNavBadges();
}

// --- Conversational Agent Engine (DSH-Go Style Timeline) ---
function renderChatStream() {
  const container = $('#chat-stream');
  if (!container) return;
  container.innerHTML = chatMessages
    .map((m) => {
      if (m.role === 'user') {
        return `<div class="msg-row msg-user"><div class="user-bubble">${esc(m.text)}</div></div>`;
      }
      return `
        <div class="msg-row msg-agent">
          ${
            m.traceSummary
              ? `<details class="agent-trace">
                   <summary>✓ ${esc(m.traceSummary)} ▸</summary>
                   <div class="agent-trace-body">${esc(m.traceDetail || m.traceSummary)}</div>
                 </details>`
              : ''
          }
          <div class="agent-bubble">
            ${m.text ? `<div class="agent-text">${esc(m.text)}</div>` : ''}
            ${m.html || ''}
          </div>
        </div>`;
    })
    .join('');

  const scrollBox = $('#chat-scroll');
  if (scrollBox && chatMessages.length) {
    requestAnimationFrame(() => {
      const lastMsg = container.lastElementChild;
      if (lastMsg) {
        lastMsg.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }
}

function buildTakeoutCardsHtml(result) {
  return `
    <div class="agent-rec-grid">
      ${result.topTakeouts
        .map(
          (item) => `
          <div class="agent-rec-card">
            <div class="agent-rec-cover">
              <img src="${esc(item.image || '/assets/takeout-beef-noodle.jpg')}" alt="${esc(item.name)}" loading="lazy" />
              <div class="recipe-cover-scrim"></div>
              <span class="recipe-cover-badge">🌙 大睡 ${'★'.repeat(item.sleepScore)}</span>
              <span class="recipe-cover-time">⏱️ ${item.etaMinutes}m · ${esc(item.budget)}</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(item.name)}</div>
              <div class="agent-rec-meta">
                <span>🥬 ${item.veggieGrams}g</span>
                <span>🥚 ${item.proteinGrams}g</span>
                <span>🔥 ${item.calories}kcal</span>
              </div>
              <p class="muted-sm">${esc(item.reason)}</p>
              <div class="agent-note-box">📋 ${esc(item.orderNote)}</div>
              <button
                type="button"
                class="auto-order-cta"
                data-auto-order="1"
                data-keyword="${esc(item.searchKeyword)}"
                data-dish="${esc(item.name)}"
                data-note="${esc(item.orderNote)}"
              >🤖 一键自动点到付款页（付款前停手）</button>
              <div class="platform-btns">
                ${DELIVERY_PLATFORMS.map(
                  (p) =>
                    `<button type="button" class="plat-btn" style="background:${p.color};color:${p.textColor}" data-launch-platform="${p.id}" data-keyword="${esc(item.searchKeyword)}" data-note="${esc(item.orderNote)}">${esc(p.name)}</button>`
                ).join('')}
                <button type="button" class="ghost-btn xs" data-log-takeout="${item.veggieGrams},${item.proteinGrams},${esc(item.name)}">✅ 记入今日</button>
              </div>
            </div>
          </div>`
        )
        .join('')}
    </div>
    <div class="agent-avoid-bar">
      <span>🚫 避雷：</span>
      ${result.avoidList.map((a) => `<span class="avoid-tag">${esc(a)}</span>`).join('')}
    </div>`;
}

function buildRecipeCardsHtml(recipes) {
  return `
    <div class="agent-rec-grid">
      ${recipes
        .map(
          (r) => `
          <div class="agent-rec-card">
            <div class="agent-rec-cover">
              <img src="${esc(r.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(r.title)}" loading="lazy" />
              <div class="recipe-cover-scrim"></div>
              <span class="recipe-cover-badge">🌙 大睡 ${'★'.repeat(r.sleepScore || 4)}</span>
              <span class="recipe-cover-time">⏱️ ${r.cookMinutes}分钟</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(r.title)}</div>
              <div class="agent-rec-meta">
                <span>🥬 ${r.veggieGrams || 0}g</span>
                <span>🥚 ${r.proteinGrams || 0}g</span>
                <span>🔥 ${r.calories || 360}kcal</span>
              </div>
              <p class="muted-sm">${esc(r.sleepTip || r.subtitle || '')}</p>
              <div class="platform-btns">
                <button type="button" class="primary-btn small" data-open-recipe="${esc(r.id)}">看做法 / 烹饪</button>
                <button type="button" class="ghost-btn small" data-assign-today-dinner="${esc(r.id)}">排进今晚</button>
              </div>
            </div>
          </div>`
        )
        .join('')}
    </div>`;
}

async function handleAgentMessage(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return;

  hapticTap('Light');
  chatMessages.push({ role: 'user', text });
  $('#dsh-hero').classList.add('minimized');
  renderChatStream();
  setPetMood('busy', '🧠 大睡卡皮正在帮你规划方案...');

  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const budget = Number($('#agent-budget-input')?.value) || 35;

  // Brief tactile thinking delay so collapsible tool bar feels responsive
  await new Promise((r) => setTimeout(r, 260));

  try {
    // 1. Pasted full recipe text (> 60 chars with ingredients/steps or newline)
    if (text.length > 60 && (/食材|步骤|做法|用料|\n/.test(text) || /^https?:\/\//.test(text))) {
      const parsed = await parseRecipeInput({ text, aiSettings: state.settings.ai });
      state.recipes.unshift(parsed.recipe);
      saveState(state);
      updateNavBadges();
      chatMessages.push({
        role: 'agent',
        traceSummary: `已调用菜谱结构化工具 · 大睡体检 ${parsed.recipe.sleepScore}★`,
        traceDetail: `识别食材 ${parsed.recipe.ingredients.length} 项、步骤 ${parsed.recipe.steps.length} 步，已存入私房菜谱库。`,
        text: `已帮你把这条食谱整理好了！大睡友好度 ${parsed.recipe.sleepScore}★，点击卡片可按人数换算或一键魔改成「大睡清淡版」。`,
        html: buildRecipeCardsHtml([parsed.recipe]),
      });
      setPetMood('happy', `📖 已收进菜谱库：${parsed.recipe.title.slice(0, 10)}！`, 'recipes');
      renderToday();
      return;
    }

    // 2. Water check-in intent
    if (/喝水|喝了.*水|大水|ml|毫升/.test(text) && !/外卖|菜|吃/.test(text)) {
      const m = text.match(/(\d{2,4})/);
      const add = m ? Math.min(2000, Number(m[1])) : 300;
      const log = ensureTodayLog(state);
      log.waterMl = (log.waterMl || 0) + add;
      saveState(state);
      const goal = state.settings.waterGoalMl || 2000;
      const left = Math.max(0, goal - log.waterMl);
      chatMessages.push({
        role: 'agent',
        traceSummary: `已记录大水 +${add}ml · 今日累计 ${log.waterMl}/${goal}ml`,
        traceDetail: '弱者喝奶茶，强者喝大水。充足饮水可维持日间代谢与脑力清晰度。',
        text: left === 0
          ? `🎉 强者喝大水！+${add}ml 已记入，今天 ${goal}ml 大水目标已圆满达成！`
          : `💧 已帮你记下 +${add}ml 大水！今天累计 ${log.waterMl}ml，离 ${goal}ml 目标还差 ${left}ml。`,
      });
      setPetMood('happy', `💧 吨吨吨 +${add}ml！继续保持~`, 'water');
      renderToday();
      return;
    }

    // 3. Fridge leftovers recipe generation
    if (/冰箱|剩菜|剩下|清库存/.test(text)) {
      const gen = await generateFridgeRecipe({ fridgeItems: text.replace(/冰箱|剩了|剩下|帮我做道菜|清库存/g, ''), aiSettings: state.settings.ai });
      state.recipes.unshift(gen.recipe);
      saveState(state);
      updateNavBadges();
      chatMessages.push({
        role: 'agent',
        traceSummary: `已调用冰箱清库存引擎 · 生成 15 分钟大睡菜谱`,
        traceDetail: `零浪费一锅焖方案，蔬菜约 ${gen.recipe.veggieGrams}g，蛋白约 ${gen.recipe.proteinGrams}g。`,
        text: `用你冰箱里的食材配好了一道 15 分钟零浪费菜谱，并已收进菜谱库：`,
        html: buildRecipeCardsHtml([gen.recipe]),
      });
      setPetMood('happy', '🧊 剩菜变大餐，省钱又助眠！', 'recipes');
      renderToday();
      return;
    }

    // 4. Grocery or Week Plan intent
    if (/买菜|清单|超市/.test(text)) {
      const weekKeys = getWeekDates().map((d) => d.key);
      const g = buildGroceryList(state, weekKeys);
      chatMessages.push({
        role: 'agent',
        traceSummary: `已汇总 7 天排菜 · 合并 ${g.totalToBuy} 项待买 · 剔除 ${g.pantryItems.length} 项家里常备`,
        traceDetail: '盐、生抽、食用油、葱姜蒜等已自动折叠。',
        text: `本周还需买 ${g.totalToBuy - g.checkedCount} 项食材（家里常备调料已自动隐藏），点下面直接去核对或复制发微信：`,
        html: `<div class="btn-row"><button class="primary-btn small" data-tab="grocery">🛒 打开完整买菜清单</button><button class="ghost-btn small" id="btn-inline-copy-grocery">📋 复制发微信</button></div>`,
      });
      setPetMood('happy', '🛒 买菜清单已帮你去重合并好啦！', 'grocery');
      renderToday();
      return;
    }

    // 5. Sleep rhythm / Poster intent
    if (/大睡|红线|几点睡|作息|提醒/.test(text) && !/外卖|吃|做饭|菜/.test(text)) {
      chatMessages.push({
        role: 'agent',
        traceSummary: `已计算 ${state.settings.bedtime} 大睡昼夜节律`,
        traceDetail: `咖啡因截止 ${rhythm.milestones[0].time} · 晚饭封筷 ${rhythm.milestones[2].time} · 断电 ${rhythm.milestones[3].time}`,
        text: `${rhythm.headline}。${rhythm.advice}`,
        html: `<div class="btn-row"><button class="primary-btn small" id="btn-inline-rhythm">🌙 展开完整节律面板</button><button class="ghost-btn small" data-tab="studio">🎨 生成大睡日报海报</button></div>`,
      });
      setPetMood('happy', `🌙 记得 ${rhythm.milestones[2].time} 前放下筷子哦！`, 'rhythm');
      renderToday();
      return;
    }

    // 6. Core Food & Takeout Decision Agent!
    const wantCook = /自己做|下厨|做饭|菜谱|开火/.test(text) && !/外卖|点单|懒|累/.test(text);
    const wantTakeout = /外卖|点单|美团|饿了么|京东|懒|累|加班|救急|晚归/.test(text);
    const mode = wantTakeout ? 'takeout' : wantCook ? 'cook' : 'auto';
    const budgetMatch = text.match(/(\d{2,3})\s*(块|元|以内)?/);
    const finalBudget = budgetMatch ? Number(budgetMatch[1]) : budget;

    const result = runLocalFoodAgent({
      mode,
      budget: finalBudget,
      userNote: text,
      rhythm,
      todayStats: stats,
      recipes: state.recipes,
      settings: state.settings,
    });

    const showTakeout = result.channel === 'takeout' || result.channel === 'late';
    chatMessages.push({
      role: 'agent',
      traceSummary: `已核对大睡红线（${rhythm.milestones[2].time}封筷）· 缺口 🥬${result.gaps.veggieGap}g / 🥚${result.gaps.proteinGap}g · 预算 ¥${finalBudget}`,
      traceDetail: result.diagnosis,
      text: showTakeout
        ? `${result.diagnosis} 我为你挑了 3 套清淡不反酸的大睡友好外卖，点红色按钮可直接自动帮你搜店加购到付款页（付款前自动停手）：`
        : `${result.diagnosis} 给你挑了 2 道最契合今晚状态的 15～20 分钟快手实拍菜谱：`,
      html: showTakeout ? buildTakeoutCardsHtml(result) : buildRecipeCardsHtml(result.topRecipes),
    });

    setPetMood(
      'happy',
      showTakeout ? '🛵 选好啦！点红色按钮我帮你点到付款页~' : '🍳 这两道清爽不油腻，吃完准点睡大觉！',
      showTakeout ? 'takeout' : 'recipes'
    );
    renderToday();
  } catch (err) {
    chatMessages.push({
      role: 'agent',
      text: `出了点小状况：${err.message || '请稍后再试'}`,
    });
    setPetMood('idle', '哎呀卡了一下，换句话再试试看~', 'quote');
    renderToday();
  }
}

function renderRecipes() {
  const q = searchQuery.trim().toLowerCase();
  const filtered = state.recipes.filter((r) => {
    const tagMatch = activeTag === 'all' || (r.tags || []).includes(activeTag);
    if (!tagMatch) return false;
    if (!q) return true;
    const blob = [r.title, r.subtitle, r.source, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)]
      .join(' ')
      .toLowerCase();
    return blob.includes(q);
  });

  if (!filtered.length) {
    $('#recipe-grid').innerHTML = `
      <div class="card" style="grid-column: 1 / -1; text-align:center; padding: 32px;">
        <p class="muted-sm">没有找到匹配的菜谱，试试清空筛选或直接导入一道小红书/抖音菜谱吧！</p>
      </div>`;
    return;
  }

  $('#recipe-grid').innerHTML = filtered
    .map(
      (r) => `
      <article class="recipe-card" data-open-recipe="${esc(r.id)}">
        <div class="recipe-cover-wrap">
          <img class="recipe-cover-img" src="${esc(r.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(r.title)}" loading="lazy" />
          <div class="recipe-cover-scrim"></div>
          <span class="recipe-cover-badge">🌙 大睡 ${'★'.repeat(r.sleepScore || 4)}${'☆'.repeat(5 - (r.sleepScore || 4))}</span>
          <span class="recipe-cover-time">⏱️ ${r.cookMinutes}分钟</span>
        </div>
        <div class="recipe-card-body">
          <h3 class="recipe-title">${esc(r.title)}</h3>
          <p class="recipe-sub">${esc(r.subtitle || r.source)}</p>
          <div class="recipe-metrics">
            <span>👥 ${r.servings}人份</span>
            <span>🥬 ${r.veggieGrams || 0}g</span>
            <span>🥚 ${r.proteinGrams || 0}g</span>
            <span>🔥 ${r.calories || 360}kcal</span>
          </div>
          <div class="tag-list">
            ${(r.tags || [])
              .map((t) => `<span class="tag-pill ${t === '大睡友好' || t === '大菜达标' ? 'good' : ''}">${esc(t)}</span>`)
              .join('')}
          </div>
        </div>
      </article>`
    )
    .join('');
}

function renderWeekPlan() {
  const week = getWeekDates();
  const recipeMap = new Map(state.recipes.map((r) => [r.id, r]));

  $('#week-plan-grid').innerHTML = week
    .map((day, idx) => {
      const plan = state.mealPlan[day.key] || {};
      const lunch = recipeMap.get(plan.lunch);
      const dinner = recipeMap.get(plan.dinner);

      const renderSlot = (slotKey, slotName, recipe) => `
        <div class="plan-slot ${recipe ? 'filled' : ''}">
          <div class="plan-slot-top">
            <span>${slotName}</span>
            ${recipe ? `<span>${recipe.cookMinutes}m · ${'★'.repeat(recipe.sleepScore)}</span>` : ''}
          </div>
          ${
            recipe
              ? `<div class="plan-slot-name">${recipe.emoji || '🍲'} ${esc(recipe.title)}</div>
                 <div class="slot-mini-actions">
                   <button class="text-btn" data-open-recipe="${esc(recipe.id)}">查看</button>
                   <button class="text-btn muted" data-pick-slot="${day.key}|${slotKey}">换菜</button>
                   <button class="text-btn muted" data-remove-slot="${day.key}|${slotKey}">移除</button>
                 </div>`
              : `<button class="text-btn" data-pick-slot="${day.key}|${slotKey}">＋ 排一道菜</button>`
          }
        </div>`;

      return `
        <div class="day-card ${idx === 0 ? 'is-today' : ''}">
          <div class="day-head">
            <span class="day-title">${esc(day.label)}</span>
            <span class="day-date">${esc(day.shortDate)} ${esc(day.weekday)}</span>
          </div>
          ${renderSlot('lunch', '☀️ 午餐', lunch)}
          ${renderSlot('dinner', '🌙 晚餐', dinner)}
        </div>`;
    })
    .join('');
}

function renderGrocery() {
  const weekKeys = getWeekDates().map((d) => d.key);
  const data = buildGroceryList(state, weekKeys);

  $('#grocery-summary').textContent = `本周共需采购 ${data.totalToBuy} 项（已购 ${data.checkedCount} 项），已自动隐藏 ${data.pantryItems.length} 项家里常备。`;
  $('#pantry-hit-count').textContent = String(data.pantryItems.length);

  const topUnbought = data.buyItems.filter((i) => !i.checked).slice(0, 3).map((i) => i.name).join(' ');
  const query = topUnbought || '生鲜蔬菜 鸡蛋 鸡胸肉';

  $('#grocery-platform-links').innerHTML = GROCERY_PLATFORMS.map(
    (p) =>
      `<a class="plat-btn" style="background:${p.color};color:#fff" href="${p.webUrl(query)}" target="_blank" rel="noopener noreferrer">${esc(p.name)} ↗</a>`
  ).join('');

  if (!data.grouped.length) {
    $('#grocery-groups').innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;"><p class="muted-sm">本周排菜还是空的，去「一周排菜」一键排满即可自动汇总。</p></div>`;
  } else {
    $('#grocery-groups').innerHTML = data.grouped
      .map(
        (g) => `
        <div class="grocery-group">
          <h3>${g.emoji} ${esc(g.label)} (${g.items.length})</h3>
          ${g.items
            .map(
              (item) => `
              <label class="grocery-item ${item.checked ? 'checked' : ''}">
                <input type="checkbox" data-toggle-grocery="${esc(item.key)}" ${item.checked ? 'checked' : ''} />
                <div>
                  <div class="g-name">${esc(item.name)}</div>
                  <div class="g-from">${esc(item.fromRecipes.slice(0, 2).join('、'))}</div>
                </div>
                <span class="g-amt">${esc(formatAmount(item.amount, item.unit))}</span>
                ${item.custom ? `<button type="button" class="text-btn muted" data-del-custom="${esc(item.id)}">✕</button>` : ''}
              </label>`
            )
            .join('')}
        </div>`
      )
      .join('');
  }

  $('#pantry-hit-list').innerHTML = data.pantryItems.length
    ? data.pantryItems.map((i) => `<span class="tag-pill">${esc(i.name)} (${esc(formatAmount(i.amount, i.unit))})</span>`).join('')
    : '<span class="muted-sm">本周排菜暂未命中家里常备项。</span>';

  $('#pantry-tags').innerHTML = state.pantry
    .map((p) => `<span class="pantry-tag">${esc(p)} <button type="button" data-del-pantry="${esc(p)}">✕</button></span>`)
    .join('');

  updateNavBadges();
}

function renderStudio() {
  $('#ai-base-url').value = state.settings.ai?.baseUrl || '';
  $('#ai-model').value = state.settings.ai?.model || 'deepseek-chat';
  $('#ai-api-key').value = state.settings.ai?.apiKey || '';
  $('#ai-use-proxy').checked = state.settings.ai?.useProxy !== false;

  $('#goal-nickname').value = state.settings.nickname || '大睡理论践行者';
  $('#goal-bedtime').value = state.settings.bedtime || '23:00';
  $('#goal-gap').value = state.settings.dinnerGapHours || 3;
  $('#goal-water').value = state.settings.waterGoalMl || 2000;
  $('#goal-veggie').value = state.settings.veggieGoalG || 400;
  $('#goal-protein').value = state.settings.proteinGoalG || 70;

  const sel = $('#poster-recipe-select');
  sel.innerHTML = state.recipes.map((r) => `<option value="${esc(r.id)}">${r.emoji || '🍲'} ${esc(r.title)}</option>`).join('');
  if (posterRecipeId && state.recipes.some((r) => r.id === posterRecipeId)) {
    sel.value = posterRecipeId;
  } else if (state.recipes[0]) {
    posterRecipeId = state.recipes[0].id;
    sel.value = posterRecipeId;
  }

  $('#poster-recipe-picker-wrap').classList.toggle('hidden', posterType !== 'recipe');
  $$('[data-poster-type]').forEach((b) => b.classList.toggle('active', b.dataset.posterType === posterType));
  drawPoster();
}

function drawPoster() {
  const canvas = $('#poster-canvas');
  if (!canvas) return;
  if (posterType === 'daily') {
    const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
    const stats = getTodayStats();
    const streak = computeSleepStreak(state);
    renderDailyReportPoster(canvas, {
      state,
      rhythm,
      todayStats: stats,
      streak,
      todayDinner: stats.todayDinner,
    });
  } else {
    const recipe = state.recipes.find((r) => r.id === posterRecipeId) || state.recipes[0];
    if (recipe) renderRecipeCardPoster(canvas, recipe);
  }
}

function openRecipeDetail(recipeId) {
  const recipe = state.recipes.find((r) => r.id === recipeId);
  if (!recipe) return;
  activeDetailRecipeId = recipe.id;
  activeDetailServings = recipe.servings || 2;
  renderRecipeDetailModal();
  $('#modal-recipe').classList.remove('hidden');
}

function renderRecipeDetailModal() {
  const recipe = state.recipes.find((r) => r.id === activeDetailRecipeId);
  if (!recipe) return;
  const ratio = activeDetailServings / Math.max(1, recipe.servings || 2);

  $('#recipe-detail-body').innerHTML = `
    <div class="detail-hero-photo">
      <img src="${esc(recipe.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(recipe.title)}" />
      <div class="detail-hero-overlay">
        <div class="detail-hero-top">
          <label class="photo-change-btn">
            📸 换成品实拍图
            <input type="file" id="input-recipe-cover" accept="image/*" hidden />
          </label>
          <button class="icon-btn" style="background:rgba(20,24,38,0.65);color:#fff;border-color:rgba(255,255,255,0.28)" data-close-modal="modal-recipe" aria-label="关闭">✕</button>
        </div>
        <div class="detail-hero-bottom">
          <h3>${esc(recipe.title)}</h3>
          <p>${esc(recipe.subtitle || '')} · 来源：${esc(recipe.source || '自建')}</p>
        </div>
      </div>
    </div>

    <div class="detail-meta-strip">
      <span class="detail-pill">🌙 大睡友好 ${'★'.repeat(recipe.sleepScore || 4)}${'☆'.repeat(5 - (recipe.sleepScore || 4))}</span>
      <span class="detail-pill">⏱️ ${recipe.cookMinutes} 分钟</span>
      <span class="detail-pill">🥬 蔬菜 ${Math.round((recipe.veggieGrams || 0) * ratio)}g</span>
      <span class="detail-pill">🥚 蛋白 ${Math.round((recipe.proteinGrams || 0) * ratio)}g</span>
      <span class="detail-pill">🔥 ${Math.round((recipe.calories || 360) * ratio)} kcal</span>
    </div>

    <div class="detail-sleep-box">
      <strong>🌙 大睡食堂体检：</strong>${esc(recipe.sleepTip || '清淡易消化，适合晚饭。')}
    </div>

    <div class="serving-bar">
      <strong>准备食材（按人数自动换算）</strong>
      <div class="serving-controls">
        <button class="icon-btn" id="btn-servings-minus">−</button>
        <strong>${activeDetailServings} 人份</strong>
        <button class="icon-btn" id="btn-servings-plus">＋</button>
      </div>
    </div>

    <div class="detail-ing-grid">
      ${(recipe.ingredients || [])
        .map((ing) => {
          const scaled = ing.amount != null ? ing.amount * ratio : null;
          return `<div class="detail-ing-row"><span>${esc(ing.name)}</span><strong>${esc(formatAmount(scaled, ing.unit))}</strong></div>`;
        })
        .join('')}
    </div>

    <strong>极简做法步骤</strong>
    <ol class="detail-steps">
      ${(recipe.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}
    </ol>

    <div class="rewrite-box">
      <strong>✨ AI 一键魔改此菜谱</strong>
      <div class="rewrite-grid">
        ${REWRITE_MODES.map(
          (m) => `<button type="button" class="rewrite-btn" data-rewrite-mode="${m.id}"><strong>${esc(m.label)}</strong><span>${esc(m.desc)}</span></button>`
        ).join('')}
      </div>
    </div>

    <div class="btn-row" style="justify-content: space-between;">
      <div class="btn-row">
        <button class="primary-btn small" id="btn-start-cook">🍳 开始做菜</button>
        <button class="ghost-btn small" id="btn-detail-poster">🎨 一图流海报</button>
        <button class="ghost-btn small" id="btn-detail-to-dinner">📅 排今晚</button>
      </div>
      <button class="danger-btn small" id="btn-delete-recipe">删除</button>
    </div>
  `;
}

// Cook Mode
async function startCookMode(recipe) {
  cookRecipe = recipe;
  cookStepIndex = 0;
  $('#modal-recipe').classList.add('hidden');
  $('#cook-overlay').classList.remove('hidden');
  $('#cook-title').textContent = recipe.title;
  renderCookStep();
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch {}
}

function stopCookMode() {
  cookTimerIntervals.forEach(clearInterval);
  cookTimerIntervals = [];
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  $('#cook-overlay').classList.add('hidden');
}

function renderCookStep() {
  if (!cookRecipe) return;
  cookTimerIntervals.forEach(clearInterval);
  cookTimerIntervals = [];
  const steps = cookRecipe.steps || [];
  const stepText = steps[cookStepIndex] || '';
  $('#cook-step-counter').textContent = `第 ${cookStepIndex + 1} / ${steps.length} 步`;
  $('#cook-step-text').textContent = stepText;
  $('#btn-cook-prev').disabled = cookStepIndex === 0;
  $('#btn-cook-next').textContent = cookStepIndex >= steps.length - 1 ? '🎉 完成出锅' : '下一步 →';

  const matches = [...stepText.matchAll(/(\d+)\s*(分钟|分|秒)/g)];
  $('#cook-timers').innerHTML = matches
    .map((m, i) => {
      const val = Number(m[1]);
      const secs = m[2].startsWith('分') ? val * 60 : val;
      return `<button type="button" class="timer-btn" data-timer-secs="${secs}" data-timer-idx="${i}">⏱️ 启动 ${val}${m[2]}倒计时</button>`;
    })
    .join('');
}

function openPickerModal(dayKey, slot) {
  pickerTarget = { dayKey, slot };
  $('#picker-title').textContent = `选择要排入的${slot === 'lunch' ? '午餐' : '晚餐'}`;
  $('#picker-list').innerHTML = state.recipes
    .map(
      (r) => `
      <div class="picker-row">
        <div>
          <strong>${r.emoji || '🍲'} ${esc(r.title)}</strong>
          <div class="muted-sm" style="margin:0;">${r.cookMinutes}分钟 · 大睡 ${'★'.repeat(r.sleepScore)} · 🥬${r.veggieGrams || 0}g</div>
        </div>
        <button class="primary-btn small" data-confirm-pick="${esc(r.id)}">选这道</button>
      </div>`
    )
    .join('');
  $('#modal-picker').classList.remove('hidden');
}

function autoFillWeek(style) {
  const week = getWeekDates();
  const sleepFriendly = state.recipes.filter((r) => (r.sleepScore || 3) >= 4);
  const highProtein = [...state.recipes].sort((a, b) => (b.proteinGrams || 0) - (a.proteinGrams || 0));
  const poolDinner = sleepFriendly.length ? sleepFriendly : state.recipes;
  const poolLunch = style === 'muscle' ? highProtein : state.recipes;

  week.forEach((day, i) => {
    state.mealPlan[day.key] = {
      lunch: poolLunch[i % poolLunch.length]?.id || '',
      dinner: poolDinner[(i + 2) % poolDinner.length]?.id || '',
    };
  });
  saveState(state);
  renderWeekPlan();
  updateNavBadges();
  showToast(style === 'muscle' ? '💪 已按薄肌高蛋白排满 7 天！' : '🌙 已按大睡轻晚餐排满 7 天，买菜清单已自动合并！');
}

function openImportModal(defaultTab = 'text') {
  importMode = defaultTab;
  importImageDataUrl = null;
  $('#import-error').classList.add('hidden');
  $('#import-image-preview').classList.add('hidden');
  $$('[data-import-mode]').forEach((b) => b.classList.toggle('active', b.dataset.importMode === importMode));
  $$('.import-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `import-pane-${importMode}`));
  $('#modal-import').classList.remove('hidden');
}

async function handleSubmitImport() {
  const errEl = $('#import-error');
  const submitBtn = $('#btn-submit-import');
  errEl.classList.add('hidden');
  submitBtn.disabled = true;
  submitBtn.textContent = '⏳ 整理中...';

  try {
    let result;
    if (importMode === 'fridge') {
      result = await generateFridgeRecipe({ fridgeItems: $('#import-fridge-input').value, aiSettings: state.settings.ai });
    } else if (importMode === 'image') {
      result = await parseRecipeInput({ text: '', imageDataUrl: importImageDataUrl, aiSettings: state.settings.ai });
    } else {
      result = await parseRecipeInput({ text: $('#import-text-input').value, aiSettings: state.settings.ai });
    }

    state.recipes.unshift(result.recipe);
    saveState(state);
    $('#modal-import').classList.add('hidden');
    $('#import-text-input').value = '';
    $('#import-fridge-input').value = '';
    updateNavBadges();
    renderRecipes();
    openRecipeDetail(result.recipe.id);
    showToast(`✨ 已整理「${result.recipe.title}」（大睡 ${result.recipe.sleepScore}★）`);
  } catch (err) {
    errEl.textContent = err.message || '解析失败';
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '✨ 立即整理';
  }
}

function downloadTextFile(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function refreshTakeoutAgentBar() {
  const status = await getTakeoutAgentStatus();
  const dot = $('#auto-order-dot');
  const txt = $('#auto-order-status-text');
  const btn = $('#btn-grant-a11y');
  const navPill = $('#nav-a11y-dot');
  if (!dot || !txt || !btn) return;

  if (status.webOnly) {
    dot.classList.remove('ready');
    txt.textContent = '原生无障碍点外卖（装 Android App 解锁自动点到付款页）';
    btn.classList.add('hidden');
    return;
  }

  if (status.accessibilityEnabled) {
    dot.classList.add('ready');
    const plats = (status.installedPlatforms || []).length;
    const llmTag = state.settings.ai?.apiKey ? ' · AI看屏' : ' · 零Key极速';
    txt.textContent = `自动点外卖 Agent 就绪（${plats}平台${llmTag} · 付款前停手）`;
    btn.textContent = '设置';
    btn.classList.remove('hidden');
    if (navPill) navPill.textContent = '自动点单';
  } else {
    dot.classList.remove('ready');
    txt.textContent = '未开启无障碍：开启后可一键自动搜店加购并填备注到付款页';
    btn.textContent = '去开启';
    btn.classList.remove('hidden');
    if (navPill) navPill.textContent = '待授权';
  }
}

function startVoiceDictation() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $('#btn-voice-input');
  if (!SpeechRec) {
    showToast('当前设备暂不支持网页语音识别，可直接打字或使用系统输入法语音');
    return;
  }
  const rec = new SpeechRec();
  rec.lang = 'zh-CN';
  rec.interimResults = false;
  micBtn.classList.add('listening');
  setPetMood('busy', '🎙️ 正在听你说，想吃啥尽管讲...');
  rec.onresult = (ev) => {
    const transcript = ev.results?.[0]?.[0]?.transcript || '';
    if (transcript) {
      $('#agent-prompt-input').value = transcript;
      handleAgentMessage(transcript);
    }
  };
  rec.onerror = () => showToast('语音识别未听到内容，请再试一次');
  rec.onend = () => micBtn.classList.remove('listening');
  rec.start();
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-tab]');
    if (navBtn) {
      switchTab(navBtn.dataset.tab);
      return;
    }

    const accentBtn = e.target.closest('button[data-accent]');
    if (accentBtn) {
      setAccent(accentBtn.dataset.accent);
      return;
    }

    const closeId = e.target.closest('[data-close-modal]')?.dataset.closeModal;
    if (closeId) {
      $(`#${closeId}`)?.classList.add('hidden');
      return;
    }
    if (e.target.classList.contains('modal-backdrop')) {
      e.target.classList.add('hidden');
      return;
    }

    // Quick prompt tiles / capsules
    const quickPrompt = e.target.closest('[data-quick-prompt]');
    if (quickPrompt) {
      handleAgentMessage(quickPrompt.dataset.quickPrompt);
      return;
    }
    const quickAction = e.target.closest('[data-quick-action]');
    if (quickAction?.dataset.quickAction === 'open-poster') {
      posterType = 'daily';
      switchTab('studio');
      return;
    }

    // Inline chat shortcuts
    if (e.target.id === 'btn-inline-rhythm') {
      $('#modal-rhythm').classList.remove('hidden');
      return;
    }
    if (e.target.id === 'btn-inline-copy-grocery') {
      const text = formatGroceryForWeChat(buildGroceryList(state, getWeekDates().map((d) => d.key)));
      navigator.clipboard?.writeText(text).then(() => showToast('📋 已复制买菜清单，快发微信吧！'));
      return;
    }

    // Water / Veggie / Protein quick add
    const waterBtn = e.target.closest('[data-add-water]');
    if (waterBtn) {
      hapticTap('Light');
      const add = Number(waterBtn.dataset.addWater);
      const log = ensureTodayLog(state);
      log.waterMl = (log.waterMl || 0) + add;
      saveState(state);
      const left = Math.max(0, (state.settings.waterGoalMl || 2000) - log.waterMl);
      setPetMood('happy', left === 0 ? '💧 强者喝大水！今日 2L 已达标！' : `💧 +${add}ml！还差 ${left}ml 达成大水目标`);
      renderToday();
      showToast(left === 0 ? '💧 今日大水目标达成！' : `💧 +${add}ml（今日累计 ${log.waterMl}ml）`);
      return;
    }

    const vegBtn = e.target.closest('[data-add-veggie]');
    if (vegBtn) {
      hapticTap('Light');
      const add = Number(vegBtn.dataset.addVeggie);
      const log = ensureTodayLog(state);
      log.extraVeggieG = (log.extraVeggieG || 0) + add;
      saveState(state);
      setPetMood('happy', `🥬 +${add}g 大菜！肠道和精力拉满~`);
      renderToday();
      showToast(`🥬 +${add}g 蔬菜已记录`);
      return;
    }

    const proBtn = e.target.closest('[data-add-protein]');
    if (proBtn) {
      hapticTap('Light');
      const add = Number(proBtn.dataset.addProtein);
      const log = ensureTodayLog(state);
      log.extraProteinG = (log.extraProteinG || 0) + add;
      saveState(state);
      setPetMood('happy', `🥚 +${add}g 优质蛋白，薄肌稳了！`);
      renderToday();
      showToast(`🥚 +${add}g 蛋白质已记录`);
      return;
    }

    // Native Accessibility One-Click Auto-Order!
    const autoOrderBtn = e.target.closest('[data-auto-order]');
    if (autoOrderBtn) {
      hapticTap('Heavy');
      const platform = $('#auto-order-platform')?.value || 'meituan';
      const keyword = autoOrderBtn.dataset.keyword || '';
      const dishName = autoOrderBtn.dataset.dish || keyword;
      const orderNote = autoOrderBtn.dataset.note || '少油少盐免辣';
      const budget = Number($('#agent-budget-input')?.value) || 35;

      setPetMood('busy', `🛵 正在拉起外卖 App 自动点「${keyword}」...`);
      startNativeAutoOrder({
        platform,
        keyword,
        dishName,
        orderNote,
        budget,
        aiBaseUrl: state.settings.ai?.baseUrl || '',
        aiModel: state.settings.ai?.model || '',
        aiApiKey: state.settings.ai?.apiKey || '',
      }).then((res) => {
        if (res?.needPermission) {
          showToast('🔐 请在「已下载的应用」开启「大睡食堂 · 自动点外卖 Agent」');
          openTakeoutAccessibilitySettings();
        } else {
          showToast(res?.message || '已启动自动点单');
        }
      });
      return;
    }

    // Manual Deep Link Launch
    const launchBtn = e.target.closest('[data-launch-platform]');
    if (launchBtn) {
      hapticTap('Medium');
      const plat = DELIVERY_PLATFORMS.find((p) => p.id === launchBtn.dataset.launchPlatform);
      const kw = launchBtn.dataset.keyword || '';
      const note = launchBtn.dataset.note || '';
      navigator.clipboard?.writeText(`${kw}\n${note}`).catch(() => {});
      if (plat) {
        openExternalDeliveryApp(plat, kw);
        showToast(`🛵 已复制防坑备注，正在打开${plat.name}...`);
      }
      return;
    }

    const logTakeoutBtn = e.target.closest('[data-log-takeout]');
    if (logTakeoutBtn) {
      hapticTap('Medium');
      const [veg, pro, name] = logTakeoutBtn.dataset.logTakeout.split(',');
      const log = ensureTodayLog(state);
      log.extraVeggieG = (log.extraVeggieG || 0) + Number(veg || 0);
      log.extraProteinG = (log.extraProteinG || 0) + Number(pro || 0);
      saveState(state);
      setPetMood('happy', `✅ 已记下今晚的${name.slice(0, 8)}！`);
      renderToday();
      showToast(`✅ 已记入今日外卖（+${veg}g 蔬菜 / +${pro}g 蛋白）`);
      return;
    }

    const assignDinnerBtn = e.target.closest('[data-assign-today-dinner]');
    if (assignDinnerBtn) {
      const todayKey = getTodayKey();
      state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: assignDinnerBtn.dataset.assignTodayDinner };
      saveState(state);
      setPetMood('happy', '🌙 今晚晚餐定啦！买菜清单已同步~');
      renderToday();
      showToast('🌙 已排进今晚晚餐');
      return;
    }

    const openRec = e.target.closest('[data-open-recipe]');
    if (openRec) {
      openRecipeDetail(openRec.dataset.openRecipe);
      return;
    }

    const filterChip = e.target.closest('[data-tag]');
    if (filterChip) {
      activeTag = filterChip.dataset.tag;
      $$('[data-tag]').forEach((b) => b.classList.toggle('active', b === filterChip));
      renderRecipes();
      return;
    }

    const pickSlotBtn = e.target.closest('[data-pick-slot]');
    if (pickSlotBtn) {
      const [dayKey, slot] = pickSlotBtn.dataset.pickSlot.split('|');
      openPickerModal(dayKey, slot);
      return;
    }

    const confirmPick = e.target.closest('[data-confirm-pick]');
    if (confirmPick && pickerTarget) {
      const { dayKey, slot } = pickerTarget;
      state.mealPlan[dayKey] = { ...(state.mealPlan[dayKey] || {}), [slot]: confirmPick.dataset.confirmPick };
      saveState(state);
      $('#modal-picker').classList.add('hidden');
      renderWeekPlan();
      renderToday();
      showToast('✅ 排菜已更新');
      return;
    }

    const removeSlot = e.target.closest('[data-remove-slot]');
    if (removeSlot) {
      const [dayKey, slot] = removeSlot.dataset.removeSlot.split('|');
      if (state.mealPlan[dayKey]) {
        delete state.mealPlan[dayKey][slot];
        saveState(state);
        renderWeekPlan();
        updateNavBadges();
      }
      return;
    }

    const delCustom = e.target.closest('[data-del-custom]');
    if (delCustom) {
      e.preventDefault();
      state.customGrocery = state.customGrocery.filter((c) => c.id !== delCustom.dataset.delCustom);
      saveState(state);
      renderGrocery();
      return;
    }

    const delPantry = e.target.closest('[data-del-pantry]');
    if (delPantry) {
      state.pantry = state.pantry.filter((p) => p !== delPantry.dataset.delPantry);
      saveState(state);
      renderGrocery();
      return;
    }

    const impTab = e.target.closest('[data-import-mode]');
    if (impTab) {
      importMode = impTab.dataset.importMode;
      $$('[data-import-mode]').forEach((b) => b.classList.toggle('active', b === impTab));
      $$('.import-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `import-pane-${importMode}`));
      return;
    }

    const sampleBtn = e.target.closest('[data-sample]');
    if (sampleBtn) {
      const s = SAMPLE_IMPORT_TEXTS[sampleBtn.dataset.sample];
      if (s) $('#import-text-input').value = s.text;
      return;
    }
    const fridgeSampleBtn = e.target.closest('[data-fridge-sample]');
    if (fridgeSampleBtn) {
      $('#import-fridge-input').value = fridgeSampleBtn.dataset.fridgeSample;
      return;
    }

    const posterTypeBtn = e.target.closest('[data-poster-type]');
    if (posterTypeBtn) {
      posterType = posterTypeBtn.dataset.posterType;
      renderStudio();
      return;
    }

    // Recipe Detail buttons
    if (e.target.id === 'btn-servings-minus') {
      activeDetailServings = Math.max(1, activeDetailServings - 1);
      renderRecipeDetailModal();
      return;
    }
    if (e.target.id === 'btn-servings-plus') {
      activeDetailServings = Math.min(12, activeDetailServings + 1);
      renderRecipeDetailModal();
      return;
    }
    if (e.target.id === 'btn-start-cook') {
      const r = state.recipes.find((x) => x.id === activeDetailRecipeId);
      if (r) startCookMode(r);
      return;
    }
    if (e.target.id === 'btn-detail-poster') {
      posterType = 'recipe';
      posterRecipeId = activeDetailRecipeId;
      $('#modal-recipe').classList.add('hidden');
      switchTab('studio');
      return;
    }
    if (e.target.id === 'btn-detail-to-dinner') {
      const todayKey = getTodayKey();
      state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: activeDetailRecipeId };
      saveState(state);
      $('#modal-recipe').classList.add('hidden');
      renderToday();
      showToast('🌙 已排进今晚晚餐！');
      return;
    }
    if (e.target.id === 'btn-delete-recipe') {
      if (state.recipes.length <= 1) return showToast('至少保留一道菜谱吧～');
      state.recipes = state.recipes.filter((x) => x.id !== activeDetailRecipeId);
      saveState(state);
      $('#modal-recipe').classList.add('hidden');
      renderRecipes();
      updateNavBadges();
      showToast('已删除该菜谱');
      return;
    }

    const rewriteBtn = e.target.closest('[data-rewrite-mode]');
    if (rewriteBtn) {
      const recipe = state.recipes.find((x) => x.id === activeDetailRecipeId);
      if (!recipe) return;
      rewriteBtn.disabled = true;
      showToast('✨ 正在改写菜谱...');
      rewriteRecipe({ recipe, modeId: rewriteBtn.dataset.rewriteMode, aiSettings: state.settings.ai })
        .then((res) => {
          state.recipes.unshift(res.recipe);
          saveState(state);
          activeDetailRecipeId = res.recipe.id;
          activeDetailServings = res.recipe.servings || 2;
          renderRecipeDetailModal();
          renderRecipes();
          updateNavBadges();
          showToast(`🎉 已生成「${res.recipe.title}」并入库！`);
        })
        .catch((err) => showToast(`改写失败：${err.message}`))
        .finally(() => {
          rewriteBtn.disabled = false;
        });
      return;
    }

    // Cook mode timer
    const timerBtn = e.target.closest('[data-timer-secs]');
    if (timerBtn && !timerBtn.classList.contains('running')) {
      let left = Number(timerBtn.dataset.timerSecs);
      timerBtn.classList.add('running');
      const tick = () => {
        const mm = String(Math.floor(left / 60)).padStart(2, '0');
        const ss = String(left % 60).padStart(2, '0');
        timerBtn.textContent = `⏱️ 剩余 ${mm}:${ss}`;
      };
      tick();
      const iv = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(iv);
          timerBtn.classList.remove('running');
          timerBtn.textContent = '🔔 时间到！';
          showToast('🔔 烹饪计时到啦！');
        } else tick();
      }, 1000);
      cookTimerIntervals.push(iv);
    }
  });

  // Change listeners
  document.addEventListener('change', (e) => {
    const key = e.target.dataset?.toggleGrocery;
    if (key) {
      state.groceryChecked[key] = e.target.checked;
      saveState(state);
      renderGrocery();
      return;
    }
    if (e.target.id === 'input-recipe-cover' && activeDetailRecipeId) {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const r = state.recipes.find((x) => x.id === activeDetailRecipeId);
        if (r) {
          r.image = String(reader.result);
          saveState(state);
          renderRecipeDetailModal();
          renderRecipes();
          showToast('📸 已替换为你的成品实拍图！');
        }
      };
      reader.readAsDataURL(file);
    }
  });

  // Drawer & Topbar controls
  $('#btn-open-drawer').addEventListener('click', openDrawer);
  $('#btn-close-drawer').addEventListener('click', closeDrawer);
  $('#drawer-backdrop').addEventListener('click', closeDrawer);

  $('#btn-open-rhythm-sheet').addEventListener('click', () => $('#modal-rhythm').classList.remove('hidden'));
  $('#btn-rhythm-card').addEventListener('click', () => $('#modal-rhythm').classList.remove('hidden'));

  $('#btn-topbar-remind').addEventListener('click', async () => {
    hapticTap('Medium');
    const res = await scheduleDailyBigSleepReminders(state.settings.bedtime, state.settings.dinnerGapHours);
    showToast(res.message);
  });

  $('#btn-new-chat').addEventListener('click', () => {
    chatMessages = [];
    switchTab('today');
    setPetMood('happy', '✨ 新对话准备好啦！今天想吃点什么？', 'quote');
  });

  // Capybara Interactive Pet (poke + triple-tap tickle!)
  $('#capy-pet').addEventListener('click', () => {
    hapticTap('Light');
    const now = Date.now();
    petTapTimestamps = [...petTapTimestamps.filter((t) => now - t < 1100), now];
    if (petTapTimestamps.length >= 3) {
      petTapTimestamps = [];
      setPetMood('happy', '💛 哈哈好痒！别挠啦快去喝口大水早点睡！', 'water');
    } else {
      const q = BIG_THEORY_QUOTES[Math.floor(Math.random() * BIG_THEORY_QUOTES.length)];
      setPetMood('happy', `🐹 ${q}`, 'quote');
    }
  });

  $('#pet-bubble').addEventListener('click', () => {
    if (petBubbleAction === 'water') {
      document.querySelector('[data-add-water="250"]')?.click();
    } else if (petBubbleAction === 'takeout') {
      handleAgentMessage('太累了帮我点一份大睡友好外卖');
    } else if (petBubbleAction === 'recipes') {
      switchTab('recipes');
    } else if (petBubbleAction === 'grocery') {
      switchTab('grocery');
    } else {
      $('#modal-rhythm').classList.remove('hidden');
    }
  });

  // Composer form (Enter to send on desktop, button on mobile)
  const promptInput = $('#agent-prompt-input');
  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#agent-form').requestSubmit();
    }
  });
  $('#agent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = promptInput.value.trim();
    if (!val) {
      handleAgentMessage('帮我推荐今晚吃什么（大睡友好）');
      return;
    }
    promptInput.value = '';
    handleAgentMessage(val);
  });

  $('#btn-composer-import').addEventListener('click', () => openImportModal('text'));
  $('#btn-voice-input').addEventListener('click', startVoiceDictation);

  // Vital sleep chip quick checkin
  $('#btn-vital-sleep').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    if (!log.dinnerDone) {
      log.dinnerDone = true;
      log.dinnerDoneAt = new Date().toISOString();
      setPetMood('happy', '🥢 漂亮！晚饭提前封筷，胃今天准时下班！');
      showToast('🥢 已记录今晚封筷！');
    } else {
      log.sleepReady = !log.sleepReady;
      log.sleepReadyAt = log.sleepReady ? new Date().toISOString() : null;
      setPetMood('happy', log.sleepReady ? '💤 晚安！明天的卷留给 AI 吧！' : '🌙 记得 23 点前关灯哦');
      showToast(log.sleepReady ? '💤 已进入大睡打卡！' : '已取消大睡打卡');
    }
    saveState(state);
    renderToday();
  });

  // Theme & Settings buttons
  $('#btn-theme-toggle').addEventListener('click', toggleTheme);
  $('#btn-theme-toggle-settings').addEventListener('click', toggleTheme);
  $('#btn-quick-import').addEventListener('click', () => { closeDrawer(); openImportModal('text'); });
  $('#btn-open-import-main').addEventListener('click', () => openImportModal('text'));
  $('#btn-submit-import').addEventListener('click', handleSubmitImport);

  const openA11y = async () => {
    hapticTap('Medium');
    const ok = await openTakeoutAccessibilitySettings();
    showToast(ok ? '👉 请在「已下载的应用」开启「大睡食堂 · 自动点外卖 Agent」' : '请在 Android 原生 App 内开启无障碍权限');
  };
  $('#btn-grant-a11y').addEventListener('click', openA11y);
  $('#btn-grant-a11y-settings').addEventListener('click', openA11y);

  // Rhythm sheet buttons
  $('#bedtime-input').addEventListener('change', (e) => {
    state.settings.bedtime = e.target.value || '23:00';
    saveState(state);
    renderToday();
    showToast(`🌙 已更新大睡时间为 ${state.settings.bedtime}`);
  });
  $('#btn-enable-reminders').addEventListener('click', async () => {
    const res = await scheduleDailyBigSleepReminders(state.settings.bedtime, state.settings.dinnerGapHours);
    showToast(res.message);
  });
  $('#btn-checkin-dinner').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    log.dinnerDone = !log.dinnerDone;
    saveState(state);
    renderToday();
    showToast(log.dinnerDone ? '🥢 今晚已封筷！' : '已取消封筷');
  });
  $('#btn-checkin-sleep').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    log.sleepReady = !log.sleepReady;
    saveState(state);
    renderToday();
    showToast(log.sleepReady ? '💤 晚安！已记录大睡打卡' : '已取消大睡打卡');
  });

  // Recipes / Plan / Grocery / Studio
  $('#recipe-search').addEventListener('input', (e) => { searchQuery = e.target.value; renderRecipes(); });
  $('#btn-auto-week-sleep').addEventListener('click', () => autoFillWeek('sleep'));
  $('#btn-auto-week-muscle').addEventListener('click', () => autoFillWeek('muscle'));
  $('#btn-clear-week').addEventListener('click', () => { state.mealPlan = {}; saveState(state); renderWeekPlan(); updateNavBadges(); showToast('已清空本周排菜'); });

  $('#custom-grocery-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#custom-grocery-name').value.trim();
    const qtyRaw = $('#custom-grocery-qty').value.trim();
    if (!name) return;
    const m = qtyRaw.match(/^([0-9.]+)\s*(.*)$/);
    state.customGrocery.push({ id: `c-${Date.now()}`, name, amount: m ? Number(m[1]) : null, unit: m ? m[2] : qtyRaw });
    saveState(state);
    $('#custom-grocery-name').value = '';
    $('#custom-grocery-qty').value = '';
    renderGrocery();
  });

  $('#btn-copy-grocery').addEventListener('click', () => {
    const text = formatGroceryForWeChat(buildGroceryList(state, getWeekDates().map((d) => d.key)));
    navigator.clipboard?.writeText(text).then(() => showToast('📋 已复制买菜清单，快去微信粘贴！'));
  });
  $('#btn-clear-checked').addEventListener('click', () => { state.groceryChecked = {}; saveState(state); renderGrocery(); showToast('已重置勾选'); });
  $('#btn-pantry-add').addEventListener('click', () => {
    const raw = $('#pantry-add-input').value.trim();
    if (!raw) return;
    raw.split(/[,，、\s]+/).map(normalizeIngredientName).filter(Boolean).forEach((item) => {
      if (!state.pantry.includes(item)) state.pantry.push(item);
    });
    $('#pantry-add-input').value = '';
    saveState(state);
    renderGrocery();
  });

  $('#import-image-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importImageDataUrl = reader.result;
      $('#import-image-preview').src = importImageDataUrl;
      $('#import-image-preview').classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  $('#poster-recipe-select').addEventListener('change', (e) => { posterRecipeId = e.target.value; drawPoster(); });
  $('#btn-download-poster').addEventListener('click', async () => {
    hapticTap('Medium');
    const filename = posterType === 'daily' ? `大睡理论践行日报-${getTodayKey()}.png` : `大睡食堂菜谱卡-${posterRecipeId}.png`;
    const mode = await sharePosterCanvas($('#poster-canvas'), filename);
    showToast(mode === 'download' ? '🎨 高清海报已保存！' : '🎨 已打开系统分享面板！');
  });

  $('#ai-settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.ai = {
      baseUrl: $('#ai-base-url').value.trim(),
      model: $('#ai-model').value.trim(),
      apiKey: $('#ai-api-key').value.trim(),
      useProxy: $('#ai-use-proxy').checked,
    };
    saveState(state);
    refreshTakeoutAgentBar();
    showToast('✅ 模型配置已保存（仅存本机）');
  });
  $('#btn-fill-deepseek').addEventListener('click', () => { $('#ai-base-url').value = 'https://api.deepseek.com/v1'; $('#ai-model').value = 'deepseek-chat'; showToast('已填入 DeepSeek 模板'); });
  $('#btn-fill-ollama').addEventListener('click', () => { $('#ai-base-url').value = 'http://127.0.0.1:11434/v1'; $('#ai-model').value = 'qwen2.5:7b'; $('#ai-api-key').value = 'ollama'; showToast('已填入本地 Ollama 模板'); });

  $('#goals-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.nickname = $('#goal-nickname').value.trim() || '大睡理论践行者';
    state.settings.bedtime = $('#goal-bedtime').value || '23:00';
    state.settings.dinnerGapHours = Math.max(2, Math.min(5, Number($('#goal-gap').value) || 3));
    state.settings.waterGoalMl = Math.max(1000, Number($('#goal-water').value) || 2000);
    state.settings.veggieGoalG = Math.max(150, Number($('#goal-veggie').value) || 400);
    state.settings.proteinGoalG = Math.max(30, Number($('#goal-protein').value) || 70);
    saveState(state);
    drawPoster();
    showToast('✅ 个人延年益寿目标已保存');
  });

  $('#btn-export-md').addEventListener('click', () => {
    downloadTextFile(`大睡食堂菜谱库-${getTodayKey()}.md`, exportRecipesAsMarkdown(state.recipes), 'text/markdown;charset=utf-8');
    showToast('📝 已导出 Markdown 菜谱库');
  });
  $('#btn-export-json').addEventListener('click', () => {
    const clean = structuredClone(state);
    if (clean.settings?.ai) clean.settings.ai.apiKey = '';
    downloadTextFile(`dashui-kitchen-backup-${getTodayKey()}.json`, JSON.stringify(clean, null, 2), 'application/json');
    showToast('💾 已导出 JSON 备份');
  });
  $('#input-import-json').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.recipes)) throw new Error('无效备份文件');
        state = { ...state, ...parsed };
        saveState(state);
        renderToday();
        renderStudio();
        showToast('📂 备份已导入！');
      } catch (err) { showToast(`导入失败：${err.message}`); }
    };
    reader.readAsText(file);
  });
  $('#btn-copy-agent-curl').addEventListener('click', () => {
    const cmd = `curl -X POST ${location.origin}/api/agent/decide -H "Content-Type: application/json" -d '{"bedtime":"23:00","mode":"takeout","budget":35,"note":"加班太累想喝热汤补蛋白"}'`;
    navigator.clipboard?.writeText(cmd).then(() => showToast('🤖 已复制 Agent API 命令'));
  });
  $('#btn-reset-demo').addEventListener('click', () => {
    state = resetToDefaultState();
    chatMessages = [];
    applyTheme();
    renderToday();
    renderStudio();
    showToast('已重置初始示例数据');
  });

  // Cook mode
  $('#btn-exit-cook').addEventListener('click', stopCookMode);
  $('#btn-cook-prev').addEventListener('click', () => { if (cookStepIndex > 0) { cookStepIndex--; renderCookStep(); } });
  $('#btn-cook-next').addEventListener('click', () => {
    if (!cookRecipe) return;
    if (cookStepIndex < cookRecipe.steps.length - 1) { cookStepIndex++; renderCookStep(); }
    else { stopCookMode(); showToast('🎉 美味出锅！早点吃完早点睡大觉！'); }
  });
  $('#btn-cook-speak').addEventListener('click', () => {
    if (!cookRecipe || !('speechSynthesis' in window)) return showToast('当前浏览器不支持语音朗读');
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(cookRecipe.steps[cookStepIndex] || '');
    u.lang = 'zh-CN';
    window.speechSynthesis.speak(u);
  });
}

// Init
applyTheme();
bindEvents();
renderToday();
refreshTakeoutAgentBar();

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshTakeoutAgentBar();
});
window.addEventListener('focus', refreshTakeoutAgentBar);

setInterval(() => {
  if (activeTab === 'today') renderToday();
}, 30000);

if (!isNativeApp() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
