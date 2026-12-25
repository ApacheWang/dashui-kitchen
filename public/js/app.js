import { BIG_THEORY_QUOTES, SAMPLE_IMPORT_TEXTS } from './data.js';
import { ICONS } from './icons.js';
import {
  loadState,
  saveState,
  getTodayKey,
  getWeekDates,
  ensureTodayLog,
  computeSleepStreak,
  getRecent7DaysNutrition,
  NUTRIENT_DRI,
  exportRecipesAsMarkdown,
  resetToDefaultState,
} from './storage.js';
import { computeCircadianPlan } from './rhythm.js';
import { buildGroceryList, formatAmount, formatGroceryForWeChat, normalizeIngredientName } from './grocery.js';
import {
  parseRecipeInput,
  generateFridgeRecipe,
  rewriteRecipe,
  chatWithLongevityAgent,
  compressImageFile,
  createThumbFromDataUrl,
  analyzeMealPhoto,
  inferMealTypeByClock,
  REWRITE_MODES,
} from './ai-engine.js';
import {
  WalkMapView,
  wgs84ToGcj02,
  haversineMeters,
  MAP_WALK_PRESETS,
  openNearbyInMapApp,
  fetchLiveAirAndWeather,
} from './walk-map.js';
import { loadHowToCookCatalog, loadCnFoodDb } from './food-db.js';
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

// Composer platform & budget cycler (replaces ugly native <select>)
const PLATFORM_OPTIONS = [
  { id: 'meituan', label: '美团外卖' },
  { id: 'eleme', label: '饿了么/闪购' },
  { id: 'jd', label: '京东秒送' },
];
const BUDGET_OPTIONS = [25, 35, 50, 80];
let selectedPlatformIdx = 0;
let selectedBudgetIdx = 1;

// Conversational Agent messages
let chatMessages = [];
let petTapTimestamps = [];
let petBubbleAction = 'water';

// Cook Mode state
let cookRecipe = null;
let cookStepIndex = 0;
let cookTimerIntervals = [];
let wakeLock = null;

// Snap Meal Photo state
let snapMealImageFull = null;
let snapMealType = inferMealTypeByClock();

// Open Recipe Catalog (313 HowToCook recipes loaded on-demand, combined with user recipes!)
let openCatalogRecipes = [];
let recipeDisplayLimit = 24;

function getAllRecipes() {
  return [...state.recipes, ...openCatalogRecipes];
}

function findRecipeById(id) {
  return state.recipes.find((r) => r.id === id) || openCatalogRecipes.find((r) => r.id === id) || null;
}

// Walk Map state ("出去走走")
let walkMap = null;
let walkActive = false;
let walkWatchId = null;
let walkTimerId = null;
let walkStartTime = 0;
let walkPoints = [];
let walkLiveMeters = 0;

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

function hydrateIcons(root = document) {
  $$('[data-icon]', root).forEach((el) => {
    const fn = ICONS[el.dataset.icon];
    if (fn) el.innerHTML = fn(el.classList.contains('vital-svg') ? 16 : 18);
  });
  const mapById = {
    'btn-open-drawer': ICONS.menu(20),
    'btn-close-drawer': ICONS.close(18),
    'btn-topbar-remind': ICONS.bell(19),
    'btn-new-chat': ICONS.plus(20),
    'btn-voice-input': ICONS.mic(17),
    'btn-send-agent': ICONS.arrowUp(18),
    'btn-map-locate': ICONS.locate(18),
  };
  for (const [id, markup] of Object.entries(mapById)) {
    const node = $(`#${id}`, root);
    if (node) node.innerHTML = markup;
  }
  $$('[data-close-modal]', root).forEach((btn) => {
    if (!btn.textContent.trim()) btn.innerHTML = ICONS.close(18);
  });
}

let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// --- Capybara Alive Pet ---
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
    }, 1400);
  } else if (mood === 'busy') {
    pet.classList.add('busy');
  }

  if (bubble && bubbleText) bubble.textContent = bubbleText;
  if (action !== null) petBubbleAction = action;
}

function getTodayStats() {
  const log = ensureTodayLog(state);
  const todayKey = getTodayKey();
  const plan = state.mealPlan[todayKey] || {};
  const recipeMap = new Map(state.recipes.map((r) => [r.id, r]));

  const loggedMeals = Array.isArray(log.meals) ? log.meals : [];
  let mealCalories = 0;
  let mealProtein = 0;
  let mealCarbs = 0;
  let mealFat = 0;
  let mealVeggie = 0;

  // Strictly sum all 16 nutrients only when measured (null means unmeasured / info missing)
  const nutrients = {};
  for (const def of NUTRIENT_DRI) {
    nutrients[def.key] = null;
  }

  if (loggedMeals.length > 0) {
    for (const m of loggedMeals) {
      mealCalories += Number(m.totalCalories) || 0;
      if (m.proteinGrams != null) mealProtein += Number(m.proteinGrams) || 0;
      if (m.carbsGrams != null) mealCarbs += Number(m.carbsGrams) || 0;
      if (m.fatGrams != null) mealFat += Number(m.fatGrams) || 0;
      if (m.veggieGrams != null) mealVeggie += Number(m.veggieGrams) || 0;
      for (const def of NUTRIENT_DRI) {
        const val = m[def.key];
        if (val !== null && val !== undefined && !Number.isNaN(Number(val))) {
          nutrients[def.key] = Math.round(((nutrients[def.key] || 0) + Number(val)) * 10) / 10;
        }
      }
    }
  } else {
    for (const slot of ['lunch', 'dinner']) {
      const r = recipeMap.get(plan[slot]);
      if (r) {
        mealVeggie += Math.round((r.veggieGrams || 0) / Math.max(1, r.servings || 1));
        mealProtein += Math.round((r.proteinGrams || 0) / Math.max(1, r.servings || 1));
      }
    }
  }

  if (log.extraProteinG) {
    nutrients.proteinGrams = Math.round(((nutrients.proteinGrams || 0) + log.extraProteinG) * 10) / 10;
  }

  return {
    caloriesKcal: Math.round(mealCalories),
    walkKcal: Math.round(log.walkKcal || 0),
    walkMeters: Math.round(log.walkMeters || 0),
    walkMinutes: Math.round(log.walkMinutes || 0),
    carbsG: Math.round(mealCarbs),
    fatG: Math.round(mealFat),
    waterMl: log.waterMl || 0,
    veggieG: Math.round(mealVeggie + (log.extraVeggieG || 0)),
    proteinG: Math.round(mealProtein + (log.extraProteinG || 0)),
    nutrients,
    loggedMeals,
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
  const accent = state.settings.accent || 'mistblue';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', accent);
  $$('button[data-accent]').forEach((b) => b.classList.toggle('active', b.dataset.accent === accent));
  syncNativeStatusBar(theme);
}

function setAccent(accent) {
  state.settings.accent = accent;
  saveState(state);
  applyTheme();
  hapticTap('Light');
  showToast('已切换主题配色');
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  state.settings.theme = cur === 'dark' ? 'light' : 'dark';
  saveState(state);
  applyTheme();
  hapticTap('Light');
  showToast(state.settings.theme === 'dark' ? '已切至深色夜幕模式' : '已切至清爽浅色模式');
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
  walk: '出去走走 · 散步地图',
  recipes: '私房菜谱库',
  plan: '一周排菜',
  grocery: '智能买菜清单',
  studio: '海报与设置',
};

function switchTab(tab) {
  activeTab = tab;
  closeDrawer();
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
  $$('.nav-btn, .dock-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#subpage-bottom-bar')?.classList.toggle('hidden', tab === 'today');
  const titleEl = $('#topbar-title');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab] || '大睡食堂';

  if (tab === 'today') renderToday();
  if (tab === 'walk') renderWalkTab();
  if (tab === 'recipes') renderRecipes();
  if (tab === 'plan') renderWeekPlan();
  if (tab === 'grocery') renderGrocery();
  if (tab === 'studio') renderStudio();
}

function updateNavBadges() {
  const rc = $('#nav-recipe-count');
  if (rc) rc.textContent = String(getAllRecipes().length);
  const allBtn = $('[data-tag="all"]');
  if (allBtn) allBtn.textContent = `全部（${getAllRecipes().length}）`;
  const weekKeys = getWeekDates().map((d) => d.key);
  const g = buildGroceryList({ ...state, recipes: getAllRecipes() }, weekKeys);
  const gc = $('#nav-grocery-count');
  if (gc) gc.textContent = String(Math.max(0, g.totalToBuy - g.checkedCount));
  const wp = $('#nav-walk-pill');
  const log = ensureTodayLog(state);
  if (wp) {
    const m = Math.round(log.walkMeters || 0);
    wp.textContent = m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`;
  }
}

function renderToday() {
  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const streak = computeSleepStreak(state);

  const calGoal = state.settings.calorieGoalKcal || 1800;
  const waterGoal = state.settings.waterGoalMl || 2000;
  const veggieGoal = state.settings.veggieGoalG || 400;
  const proteinGoal = state.settings.proteinGoalG || 70;

  $('#topbar-status-line').textContent = `${stats.caloriesKcal}/${calGoal}kcal · 大水 ${stats.waterMl}ml · ${state.settings.bedtime}大睡`;
  $('#hero-headline').textContent = rhythm.headline;

  $('#vital-calories').textContent = `${stats.caloriesKcal} kcal`;
  $('#vital-water').textContent = `${stats.waterMl}ml`;
  $('#vital-veggie').textContent = `${stats.veggieG}g`;
  $('#vital-sleep').textContent = `${Math.max(1, streak)}天`;
  $('#vital-sleep-sub').textContent = stats.sleepReady ? '已大睡' : stats.dinnerDone ? '已封筷' : '去封筷';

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

  const netCal = Math.max(0, stats.caloriesKcal - stats.walkKcal);
  $('#stat-calories-text').textContent = stats.walkKcal > 0
    ? `${stats.caloriesKcal} - 散步${stats.walkKcal} = ${netCal} / ${calGoal} kcal`
    : `${stats.caloriesKcal} / ${calGoal} kcal`;
  $('#bar-calories').style.width = `${Math.min(100, Math.round((stats.caloriesKcal / calGoal) * 100))}%`;
  $('#macro-protein-val').textContent = `${stats.proteinG}g`;
  $('#macro-carbs-val').textContent = `${stats.carbsG}g`;
  $('#macro-fat-val').textContent = `${stats.fatG}g`;
  $('#macro-veggie-val').textContent = `${stats.veggieG}g`;

  $('#stat-water-text').textContent = `${stats.waterMl} / ${waterGoal} ml`;
  $('#bar-water').style.width = `${Math.min(100, Math.round((stats.waterMl / waterGoal) * 100))}%`;
  $('#stat-veggie-text').textContent = `${stats.veggieG} / ${veggieGoal} g`;
  $('#bar-veggie').style.width = `${Math.min(100, Math.round((stats.veggieG / veggieGoal) * 100))}%`;
  $('#stat-protein-text').textContent = `${stats.proteinG} / ${proteinGoal} g`;
  $('#bar-protein').style.width = `${Math.min(100, Math.round((stats.proteinG / proteinGoal) * 100))}%`;

  renderNutritionLedger(stats, calGoal);

  $('#btn-checkin-dinner').textContent = stats.dinnerDone ? '今日已封筷 ✓' : '已放下筷子';
  $('#btn-checkin-sleep').textContent = stats.sleepReady ? '已进入大睡 ✓' : '准备断电大睡';

  if (!chatMessages.length) {
    if (stats.waterMl < waterGoal) {
      setPetMood('idle', `今日大水还差 ${waterGoal - stats.waterMl}ml，点我记 +250ml`, 'water');
    } else if (rhythm.minsToDinnerCutoff <= 60 && rhythm.minsToDinnerCutoff > 0) {
      setPetMood('idle', '临近晚饭封筷线，点我一键挑大睡外卖', 'takeout');
    } else {
      setPetMood('idle', '电脑负责 Coding，我陪你吃好睡大觉', 'quote');
    }
  }

  $('#dsh-hero').classList.toggle('minimized', chatMessages.length > 0);
  renderChatStream();
  updateNavBadges();
}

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
                   <summary>${ICONS.check(14)} <span>${esc(m.traceSummary)}</span></summary>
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

  if (chatMessages.length) {
    requestAnimationFrame(() => {
      container.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
              <span class="recipe-cover-badge">大睡 ${'★'.repeat(item.sleepScore)}</span>
              <span class="recipe-cover-time">${item.etaMinutes}分钟 · ${esc(item.budget)}</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(item.name)}</div>
              <div class="agent-rec-meta">
                <span>蔬菜 ${item.veggieGrams}g</span>
                <span>蛋白 ${item.proteinGrams}g</span>
                <span>约 ${item.calories} kcal</span>
              </div>
              <p class="muted-sm">${esc(item.reason)}</p>
              <div class="agent-note-box">${esc(item.orderNote)}</div>
              <button
                type="button"
                class="auto-order-cta"
                data-auto-order="1"
                data-keyword="${esc(item.searchKeyword)}"
                data-dish="${esc(item.name)}"
                data-note="${esc(item.orderNote)}"
              >${ICONS.bolt(15)} 一键自动点到付款页（付款前停手）</button>
              <div class="platform-btns">
                ${DELIVERY_PLATFORMS.map(
                  (p) =>
                    `<button type="button" class="plat-btn" style="background:${p.color};color:${p.textColor}" data-launch-platform="${p.id}" data-keyword="${esc(item.searchKeyword)}" data-note="${esc(item.orderNote)}">${esc(p.name)}</button>`
                ).join('')}
                <button type="button" class="soft-btn sm" data-log-takeout="${item.veggieGrams},${item.proteinGrams},${esc(item.name)}">记入今日</button>
              </div>
            </div>
          </div>`
        )
        .join('')}
    </div>
    <div class="agent-avoid-bar">
      <span>今晚避雷：</span>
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
              <span class="recipe-cover-badge">大睡 ${'★'.repeat(r.sleepScore || 4)}</span>
              <span class="recipe-cover-time">${r.cookMinutes}分钟</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(r.title)}</div>
              <div class="agent-rec-meta">
                <span>蔬菜 ${r.veggieGrams || 0}g</span>
                <span>蛋白 ${r.proteinGrams || 0}g</span>
                <span>约 ${r.calories || 360} kcal</span>
              </div>
              <p class="muted-sm">${esc(r.sleepTip || r.subtitle || '')}</p>
              <div class="platform-btns">
                <button type="button" class="accent-btn sm" data-open-recipe="${esc(r.id)}">看做法 / 烹饪</button>
                <button type="button" class="soft-btn sm" data-assign-today-dinner="${esc(r.id)}">排进今晚</button>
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
  setPetMood('busy', '正在为你核对节律与清淡方案…');

  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const budget = BUDGET_OPTIONS[selectedBudgetIdx] || 35;

  await new Promise((r) => setTimeout(r, 220));

  try {
    if (text.length > 60 && (/食材|步骤|做法|用料|\n/.test(text) || /^https?:\/\//.test(text))) {
      const parsed = await parseRecipeInput({ text, aiSettings: state.settings.ai });
      state.recipes.unshift(parsed.recipe);
      saveState(state);
      updateNavBadges();
      chatMessages.push({
        role: 'agent',
        traceSummary: `菜谱结构化完成 · 大睡体检 ${parsed.recipe.sleepScore}★`,
        traceDetail: `已识别食材 ${parsed.recipe.ingredients.length} 项与步骤 ${parsed.recipe.steps.length} 步，存入私房菜谱库。`,
        text: `已帮你把这条食谱整理好并入库，大睡友好度 ${parsed.recipe.sleepScore}★，点击卡片可一键魔改成大睡清淡版。`,
        html: buildRecipeCardsHtml([parsed.recipe]),
      });
      setPetMood('happy', `已收录「${parsed.recipe.title.slice(0, 10)}」`, 'recipes');
      renderToday();
      return;
    }

    // Real LLM Longevity Brain (when user configured API key in Settings!)
    if (state.settings.ai?.baseUrl && state.settings.ai?.model && state.settings.ai?.apiKey) {
      setPetMood('busy', `正在调用 ${state.settings.ai.model} 深度思考…`);
      const brain = await chatWithLongevityAgent({
        userText: text,
        history: chatMessages.slice(0, -1),
        rhythm,
        stats,
        settings: state.settings,
      });

      if (brain) {
        let extraHtml = '';
        let traceSummary = `${brain.model} 思考完成`;
        const args = brain.args || {};

        if (brain.tool === 'add_water') {
          const add = Math.min(2000, Math.max(50, Number(args.ml) || 250));
          const log = ensureTodayLog(state);
          log.waterMl = (log.waterMl || 0) + add;
          saveState(state);
          traceSummary += ` · 自动记录大水 +${add}ml`;
        } else if (brain.tool === 'add_veggie') {
          const add = Math.min(1000, Math.max(50, Number(args.grams) || 150));
          const log = ensureTodayLog(state);
          log.extraVeggieG = (log.extraVeggieG || 0) + add;
          saveState(state);
          traceSummary += ` · 记录大菜 +${add}g`;
        } else if (brain.tool === 'add_protein') {
          const add = Math.min(200, Math.max(5, Number(args.grams) || 20));
          const log = ensureTodayLog(state);
          log.extraProteinG = (log.extraProteinG || 0) + add;
          saveState(state);
          traceSummary += ` · 记录蛋白 +${add}g`;
        } else if (brain.tool === 'checkin_dinner') {
          const log = ensureTodayLog(state);
          log.dinnerDone = true;
          saveState(state);
          traceSummary += ' · 已打卡今晚封筷';
        } else if (brain.tool === 'checkin_sleep') {
          const log = ensureTodayLog(state);
          log.sleepReady = true;
          saveState(state);
          traceSummary += ' · 已打卡准备大睡';
        } else if (brain.tool === 'recommend_takeout') {
          const res = runLocalFoodAgent({
            mode: 'takeout',
            budget: Number(args.budget) || budget,
            userNote: args.query || text,
            rhythm,
            todayStats: stats,
            recipes: state.recipes,
            settings: state.settings,
          });
          extraHtml = buildTakeoutCardsHtml(res);
          traceSummary += ` · 匹配 3 套大睡友好外卖（预算 ¥${Number(args.budget) || budget}）`;
        } else if (brain.tool === 'recommend_cook') {
          const res = runLocalFoodAgent({
            mode: 'cook',
            budget: Number(args.budget) || budget,
            userNote: args.query || text,
            rhythm,
            todayStats: stats,
            recipes: state.recipes,
            settings: state.settings,
          });
          extraHtml = buildRecipeCardsHtml(res.topRecipes);
          traceSummary += ' · 匹配快手大睡菜谱';
        } else if (brain.tool === 'generate_fridge') {
          const gen = await generateFridgeRecipe({ fridgeItems: args.query || text, aiSettings: state.settings.ai });
          state.recipes.unshift(gen.recipe);
          saveState(state);
          updateNavBadges();
          extraHtml = buildRecipeCardsHtml([gen.recipe]);
          traceSummary += ' · 生成冰箱清库存菜谱';
        } else if (brain.tool === 'show_grocery') {
          extraHtml = `<div class="btn-row"><button class="accent-btn sm" data-tab="grocery">打开买菜清单</button><button class="soft-btn sm" id="btn-inline-copy-grocery">复制发微信</button></div>`;
          traceSummary += ' · 调出本周买菜清单';
        } else if (brain.tool === 'open_poster') {
          extraHtml = `<div class="btn-row"><button class="accent-btn sm" data-tab="studio">打开 3:4 战报海报工坊</button></div>`;
          traceSummary += ' · 准备生成大睡海报';
        } else if (brain.tool === 'auto_order') {
          const plat = args.platform || PLATFORM_OPTIONS[selectedPlatformIdx]?.id || 'meituan';
          const kw = args.keyword || args.query || '潮汕牛肉粿条';
          const note = args.orderNote || '少油少盐免辣，加一份青菜';
          extraHtml = `<div class="btn-row"><button type="button" class="auto-order-cta" data-auto-order="1" data-keyword="${esc(kw)}" data-dish="${esc(kw)}" data-note="${esc(note)}">${ICONS.bolt(15)} 立即拉起自动点「${esc(kw)}」到付款页</button></div>`;
          traceSummary += ` · 已准备好自动点单「${kw}」`;
        }

        chatMessages.push({
          role: 'agent',
          traceSummary,
          traceDetail: brain.reasoning || `模型：${brain.model} · 工具：${brain.tool}`,
          text: brain.reply,
          html: extraHtml,
        });
        setPetMood('happy', brain.tool === 'none' ? '思考完啦，照顾好身体最重要' : '已帮你处理好啦！');
        renderToday();
        return;
      }
    }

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
        traceSummary: `记录大水 +${add}ml · 今日 ${log.waterMl}/${goal}ml`,
        traceDetail: '保持充足饮水能稳定代谢与下午前额叶清醒度。',
        text: left === 0
          ? `强者喝大水！+${add}ml 已记入，今日 ${goal}ml 大水目标圆满达成。`
          : `已记下 +${add}ml 大水，今日累计 ${log.waterMl}ml，距离目标还差 ${left}ml。`,
      });
      setPetMood('happy', `吨吨吨 +${add}ml，状态拉满`, 'water');
      renderToday();
      return;
    }

    if (/冰箱|剩菜|剩下|清库存/.test(text)) {
      const gen = await generateFridgeRecipe({
        fridgeItems: text.replace(/冰箱|剩了|剩下|帮我做道菜|清库存/g, ''),
        aiSettings: state.settings.ai,
      });
      state.recipes.unshift(gen.recipe);
      saveState(state);
      updateNavBadges();
      chatMessages.push({
        role: 'agent',
        traceSummary: '冰箱清库存引擎 · 生成 15 分钟暖胃菜',
        traceDetail: `零浪费一锅焖，蔬菜约 ${gen.recipe.veggieGrams}g，蛋白约 ${gen.recipe.proteinGrams}g。`,
        text: '用冰箱现有食材为你凑好了 15 分钟零浪费菜谱，并已同步入库：',
        html: buildRecipeCardsHtml([gen.recipe]),
      });
      setPetMood('happy', '剩菜变暖胃大餐，省钱又助眠', 'recipes');
      renderToday();
      return;
    }

    if (/买菜|清单|超市/.test(text)) {
      const g = buildGroceryList(state, getWeekDates().map((d) => d.key));
      chatMessages.push({
        role: 'agent',
        traceSummary: `汇总 7 天排菜 · ${g.totalToBuy} 项待买 · 折叠 ${g.pantryItems.length} 项常备`,
        traceDetail: '油盐酱醋葱姜蒜等家里常备品已自动剔除。',
        text: `本周还有 ${g.totalToBuy - g.checkedCount} 项食材需要采购：`,
        html: `<div class="btn-row"><button class="accent-btn sm" data-tab="grocery">打开买菜清单</button><button class="soft-btn sm" id="btn-inline-copy-grocery">复制发微信</button></div>`,
      });
      setPetMood('happy', '买菜清单已为你合并去重', 'grocery');
      renderToday();
      return;
    }

    if (/大睡|红线|几点睡|作息|提醒/.test(text) && !/外卖|吃|做饭|菜/.test(text)) {
      chatMessages.push({
        role: 'agent',
        traceSummary: `计算 ${state.settings.bedtime} 大睡昼夜节律`,
        traceDetail: `停咖啡 ${rhythm.milestones[0].time} · 晚饭封筷 ${rhythm.milestones[2].time} · 断电 ${rhythm.milestones[3].time}`,
        text: `${rhythm.headline}。${rhythm.advice}`,
        html: `<div class="btn-row"><button class="accent-btn sm" id="btn-inline-rhythm">展开完整节律</button><button class="soft-btn sm" data-tab="studio">生成大睡海报</button></div>`,
      });
      setPetMood('happy', `记得 ${rhythm.milestones[2].time} 前放下筷子`, 'rhythm');
      renderToday();
      return;
    }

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
      traceSummary: `核对 ${rhythm.milestones[2].time} 封筷红线 · 缺口 菜${result.gaps.veggieGap}g / 蛋白${result.gaps.proteinGap}g · 预算 ¥${finalBudget}`,
      traceDetail: result.diagnosis,
      text: showTakeout
        ? `${result.diagnosis} 为你筛选了 3 套清淡不反酸的大睡友好外卖，点击主按钮可自动搜店加购到付款页（付款前自动停手）：`
        : `${result.diagnosis} 为你挑选了 2 道最契合今晚状态的快手实拍菜谱：`,
      html: showTakeout ? buildTakeoutCardsHtml(result) : buildRecipeCardsHtml(result.topRecipes),
    });

    setPetMood(
      'happy',
      showTakeout ? '选好啦，点按钮我替你点到付款页' : '清爽不油腻，吃完准点睡大觉',
      showTakeout ? 'takeout' : 'recipes'
    );
    renderToday();
  } catch (err) {
    chatMessages.push({ role: 'agent', text: `处理时遇到一点问题：${err.message || '请稍后再试'}` });
    setPetMood('idle', '刚才晃神了，再发一次试试', 'quote');
    renderToday();
  }
}

function renderRecipes() {
  const q = searchQuery.trim().toLowerCase();
  const all = getAllRecipes();
  const filtered = all.filter((r) => {
    const tagMatch = activeTag === 'all' || r.category === activeTag || (r.tags || []).includes(activeTag);
    if (!tagMatch) return false;
    if (!q) return true;
    const blob = [r.title, r.subtitle, r.category, r.source, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)]
      .join(' ')
      .toLowerCase();
    return blob.includes(q);
  });

  if (!filtered.length) {
    $('#recipe-grid').innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;padding:34px;"><p class="muted-sm">没有找到匹配菜谱，试试清空筛选或直接导入一道新菜谱。</p></div>`;
    return;
  }

  const visible = filtered.slice(0, recipeDisplayLimit);
  const moreCount = filtered.length - visible.length;

  $('#recipe-grid').innerHTML =
    visible
      .map(
        (r) => `
        <article class="recipe-card" data-open-recipe="${esc(r.id)}">
          <div class="recipe-cover-wrap">
            <img class="recipe-cover-img" src="${esc(r.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(r.title)}" loading="lazy" />
            <div class="recipe-cover-scrim"></div>
            <span class="recipe-cover-badge">大睡 ${'★'.repeat(r.sleepScore || 4)}${'☆'.repeat(5 - (r.sleepScore || 4))}</span>
            <span class="recipe-cover-time">${r.cookMinutes}分钟</span>
          </div>
          <div class="recipe-card-body">
            <h3 class="recipe-title">${esc(r.title)}</h3>
            <p class="recipe-sub">${esc(r.subtitle || r.source)}</p>
            <div class="recipe-metrics">
              <span>${r.servings}人份</span>
              <span>蔬菜 ${r.veggieGrams || 0}g</span>
              <span>蛋白 ${r.proteinGrams || 0}g</span>
              <span>${r.calories || 360} kcal</span>
            </div>
            <div class="tag-list">
              ${(r.tags || [])
                .map((t) => `<span class="tag-pill ${t === '大睡友好' || t === '大菜达标' ? 'good' : ''}">${esc(t)}</span>`)
                .join('')}
            </div>
          </div>
        </article>`
      )
      .join('') +
    (moreCount > 0
      ? `<div style="grid-column:1/-1;text-align:center;padding:8px 0 18px;">
           <button type="button" class="soft-btn" id="btn-load-more-recipes">展开更多菜谱（还有 ${moreCount} 道）</button>
         </div>`
      : '');
}

function renderWeekPlan() {
  const week = getWeekDates();
  const recipeMap = new Map(getAllRecipes().map((r) => [r.id, r]));

  $('#week-plan-grid').innerHTML = week
    .map((day, idx) => {
      const plan = state.mealPlan[day.key] || {};
      const lunch = recipeMap.get(plan.lunch);
      const dinner = recipeMap.get(plan.dinner);

      const renderSlot = (slotKey, slotName, recipe) => `
        <div class="plan-slot">
          <div class="plan-slot-top">
            <span>${slotName}</span>
            ${recipe ? `<span>${recipe.cookMinutes}m · ${'★'.repeat(recipe.sleepScore)}</span>` : ''}
          </div>
          ${
            recipe
              ? `<div class="plan-slot-name">${esc(recipe.title)}</div>
                 <div class="slot-mini-actions">
                   <button class="text-btn" data-open-recipe="${esc(recipe.id)}">查看</button>
                   <button class="text-btn muted" data-pick-slot="${day.key}|${slotKey}">换菜</button>
                   <button class="text-btn muted" data-remove-slot="${day.key}|${slotKey}">移除</button>
                 </div>`
              : `<button class="text-btn" data-pick-slot="${day.key}|${slotKey}">+ 排一道菜</button>`
          }
        </div>`;

      return `
        <div class="day-card ${idx === 0 ? 'is-today' : ''}">
          <div class="day-head">
            <span class="day-title">${esc(day.label)}</span>
            <span class="day-date">${esc(day.shortDate)} ${esc(day.weekday)}</span>
          </div>
          ${renderSlot('lunch', '午餐', lunch)}
          ${renderSlot('dinner', '晚餐', dinner)}
        </div>`;
    })
    .join('');
}

function renderGrocery() {
  const data = buildGroceryList({ ...state, recipes: getAllRecipes() }, getWeekDates().map((d) => d.key));
  $('#grocery-summary').textContent = `本周共 ${data.totalToBuy} 项待买（已购 ${data.checkedCount} 项），已隐藏 ${data.pantryItems.length} 项家里常备。`;
  $('#pantry-hit-count').textContent = String(data.pantryItems.length);

  const topUnbought = data.buyItems.filter((i) => !i.checked).slice(0, 3).map((i) => i.name).join(' ');
  const query = topUnbought || '生鲜蔬菜 鸡蛋 鸡胸肉';

  $('#grocery-platform-links').innerHTML = GROCERY_PLATFORMS.map(
    (p) =>
      `<a class="plat-btn" style="background:${p.color};color:#fff" href="${p.webUrl(query)}" target="_blank" rel="noopener noreferrer">${esc(p.name)} ↗</a>`
  ).join('');

  if (!data.grouped.length) {
    $('#grocery-groups').innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:20px;"><p class="muted-sm">本周排菜还是空的，去「排菜」一键排满即可自动合并食材。</p></div>`;
  } else {
    $('#grocery-groups').innerHTML = data.grouped
      .map(
        (g) => `
        <div class="grocery-group">
          <h3>${esc(g.label)}（${g.items.length}）</h3>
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
                ${item.custom ? `<button type="button" class="text-btn muted" data-del-custom="${esc(item.id)}">移除</button>` : ''}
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
    .map((p) => `<span class="pantry-tag">${esc(p)} <button type="button" data-del-pantry="${esc(p)}">×</button></span>`)
    .join('');

  updateNavBadges();
}

function renderNutritionLedger(stats, calGoal) {
  const meals = stats.loggedMeals || [];
  $('#ledger-meal-count').textContent = `${meals.length} 顿已记录`;
  $('#ledger-goal-line').textContent = `目标 ${calGoal} kcal`;

  // Full 16-nutrient dashboard (strictly distinguish unmeasured vs measured)
  const nutGrid = $('#nutrient-full-grid');
  const gapEl = $('#nutrient-gap-tip');
  const covTag = $('#nutrient-coverage-tag');
  if (nutGrid) {
    const measuredDefs = [];
    const warnings = [];
    const deficits = [];

    nutGrid.innerHTML = NUTRIENT_DRI.map((def) => {
      const goal = def.key === 'proteinGrams' ? state.settings.proteinGoalG || def.goal : def.goal;
      const val = stats.nutrients?.[def.key];
      const hasVal = val !== null && val !== undefined;
      if (hasVal) measuredDefs.push(def);

      const pct = hasVal ? Math.round((val / goal) * 100) : 0;
      const isOverLimit = hasVal && def.limit && pct > 100;
      const isGood = hasVal && !def.limit && pct >= 70;

      if (isOverLimit) warnings.push(`${def.label}已达 ${val}${def.unit}（超出建议上限）`);
      if (hasVal && !def.limit && pct < 45 && meals.length > 0) {
        deficits.push({ label: def.label, pct, foods: def.foods });
      }

      return `
        <div class="nut-tile">
          <div class="nut-tile-top">
            <span>${esc(def.label)}</span>
            <strong class="${!hasVal ? 'missing' : isOverLimit ? 'warn' : ''}">${hasVal ? `${val}/${goal}${def.unit}` : '未测到'}</strong>
          </div>
          <div class="nut-mini-bar">
            <div class="nut-mini-fill ${isOverLimit ? 'warn' : isGood ? 'good' : ''}" style="width:${Math.min(100, pct)}%"></div>
          </div>
        </div>`;
    }).join('');

    if (covTag) {
      covTag.textContent = measuredDefs.length ? `已测 ${measuredDefs.length}/16 项` : '拍饭后自动计算';
    }

    if (gapEl) {
      const tips = [];
      if (warnings.length) tips.push(`注意控制：${warnings.slice(0, 2).join('；')}。`);
      if (deficits.length) {
        const topGaps = deficits.sort((a, b) => a.pct - b.pct).slice(0, 2);
        tips.push(
          `今日偏缺：${topGaps.map((g) => `${g.label}（可补：${g.foods}）`).join('；')}。`
        );
      }
      if (tips.length) {
        gapEl.textContent = tips.join(' ');
        gapEl.classList.remove('hidden');
      } else {
        gapEl.classList.add('hidden');
      }
    }
  }

  const listEl = $('#meal-log-list');
  if (listEl) {
    if (!meals.length) {
      listEl.innerHTML = `<p class="muted-sm" style="margin:2px 0;">今天还没拍过饭哦，点上面「拍一顿饭算卡路里」即可自动累计每日热量与 16 项营养。</p>`;
    } else {
      listEl.innerHTML = meals
        .map((m) => {
          const t = m.loggedAt ? new Date(m.loggedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
          const itemStr = (m.items || []).map((i) => `${i.name} ${i.calories}kcal`).join(' · ');
          const macroLine = m.caloriesOnly
            ? `${t} · 信息缺失，本餐仅估算热量`
            : [
                t,
                m.proteinGrams != null ? `蛋白 ${m.proteinGrams}g` : null,
                m.carbsGrams != null ? `碳水 ${m.carbsGrams}g` : null,
                m.fatGrams != null ? `脂肪 ${m.fatGrams}g` : null,
                m.fiberGrams != null ? `纤维 ${m.fiberGrams}g` : null,
                m.sodiumMg != null ? `钠 ${m.sodiumMg}mg` : null,
              ]
                .filter(Boolean)
                .join(' · ');
          return `
            <div class="meal-log-card">
              ${m.thumb ? `<img class="meal-log-thumb" src="${m.thumb}" alt="${esc(m.mealName)}" />` : ''}
              <div class="meal-log-body">
                <div class="meal-log-top">
                  <strong>[${esc(m.mealType || '餐')}] ${esc(m.mealName)}</strong>
                  <span class="meal-log-cal">${m.totalCalories} kcal</span>
                </div>
                <div class="meal-log-macros">${esc(macroLine)}</div>
                ${itemStr ? `<div class="meal-log-items">${esc(itemStr)}</div>` : ''}
                <button type="button" class="text-btn muted" data-del-meal="${esc(m.id)}" style="margin-top:4px;">删除记录</button>
              </div>
            </div>`;
        })
        .join('');
    }
  }

  const chartEl = $('#week-cal-chart');
  if (chartEl) {
    const days = getRecent7DaysNutrition(state);
    const maxCal = Math.max(calGoal, ...days.map((d) => d.calories), 500);
    chartEl.innerHTML = days
      .map((d) => {
        const pct = d.calories > 0 ? Math.max(8, Math.round((d.calories / maxCal) * 100)) : 0;
        const over = d.calories > calGoal;
        return `
          <div class="wcal-col">
            <span class="wcal-val">${d.calories || ''}</span>
            <div class="wcal-bar-wrap"><div class="wcal-bar ${over ? 'over' : ''}" style="height:${pct}%"></div></div>
            <span class="wcal-day">${esc(d.label)}</span>
          </div>`;
      })
      .join('');
  }
}

function openSnapMealModal() {
  snapMealImageFull = null;
  snapMealType = inferMealTypeByClock();
  $('#snap-error').classList.add('hidden');
  $('#snap-meal-note').value = '';
  $('#snap-meal-file').value = '';
  $('#snap-meal-preview').classList.add('hidden');
  $('#snap-upload-empty').classList.remove('hidden');
  $$('#snap-meal-type-seg [data-meal-type]').forEach((b) =>
    b.classList.toggle('active', b.dataset.mealType === snapMealType)
  );
  $('#modal-snap-meal').classList.remove('hidden');
}

function buildMealResultCardHtml(meal) {
  const measuredEntries = NUTRIENT_DRI.filter(
    (d) => meal[d.key] !== null && meal[d.key] !== undefined && !Number.isNaN(Number(meal[d.key]))
  );
  const coreMacros = [
    { label: '蛋白质', val: meal.proteinGrams, unit: 'g' },
    { label: '碳水', val: meal.carbsGrams, unit: 'g' },
    { label: '脂肪', val: meal.fatGrams, unit: 'g' },
    { label: '膳食纤维', val: meal.fiberGrams, unit: 'g' },
  ].filter((x) => x.val !== null && x.val !== undefined);

  const microHighlights = [
    { label: '钠', val: meal.sodiumMg, unit: 'mg', warn: (meal.sodiumMg || 0) >= 850 },
    { label: '糖', val: meal.sugarGrams, unit: 'g', warn: (meal.sugarGrams || 0) >= 15 },
    { label: '钾', val: meal.potassiumMg, unit: 'mg', warn: false },
    { label: '钙', val: meal.calciumMg, unit: 'mg', warn: false },
    { label: '镁', val: meal.magnesiumMg, unit: 'mg', warn: false },
    { label: '铁', val: meal.ironMg, unit: 'mg', warn: false },
    { label: '维C', val: meal.vitaminCMg, unit: 'mg', warn: false },
    { label: '维D', val: meal.vitaminDMcg, unit: 'μg', warn: false },
  ].filter((x) => x.val !== null && x.val !== undefined);

  return `
    <div class="meal-result-card">
      ${meal.thumb ? `<img class="meal-result-cover" src="${meal.thumb}" alt="${esc(meal.mealName)}" />` : ''}
      <div class="meal-result-inner">
        <div class="meal-result-header">
          <div>
            <strong style="font-size:0.98rem;">[${esc(meal.mealType)}] ${esc(meal.mealName)}</strong>
            ${meal.giLevel ? `<span class="gi-badge ${meal.giLevel === '高GI' ? 'high' : ''}">${esc(meal.giLevel)}</span>` : ''}
            ${
              meal.sleepScore
                ? `<div class="muted-sm" style="margin:2px 0 0;">大睡友好度 ${'★'.repeat(meal.sleepScore)}${'☆'.repeat(5 - meal.sleepScore)}</div>`
                : ''
            }
          </div>
          <span class="meal-result-kcal">${meal.totalCalories} kcal</span>
        </div>

        ${
          meal.caloriesOnly || measuredEntries.length === 0
            ? `<div class="calories-only-badge">信息缺失 · 严格不编造原则，本餐仅估算总热量</div>`
            : `
              ${
                coreMacros.length
                  ? `<div class="meal-macro-grid">
                      ${coreMacros.map((x) => `<div class="meal-macro-pill"><strong>${x.val}${x.unit}</strong><span>${x.label}</span></div>`).join('')}
                    </div>`
                  : ''
              }
              ${
                microHighlights.length
                  ? `<div class="micro-chip-strip">
                      ${microHighlights
                        .map((x) => `<span class="micro-chip ${x.warn ? 'warn' : ''}">${x.label} ${x.val}${x.unit}</span>`)
                        .join('')}
                    </div>`
                  : ''
              }
              <details class="nutrient-details-fold">
                <summary>展开全部 ${measuredEntries.length} 项实测营养明细（占日需 %DV）▾</summary>
                <div class="meal-breakdown-list" style="margin-top:8px;">
                  ${measuredEntries
                    .map((d) => {
                      const pct = Math.round((Number(meal[d.key]) / d.goal) * 100);
                      return `<div class="meal-breakdown-row"><span>${esc(d.label)}</span><strong>${meal[d.key]}${d.unit}（${pct}%）</strong></div>`;
                    })
                    .join('')}
                </div>
              </details>`
        }

        ${
          meal.items?.length
            ? `<div class="meal-breakdown-list">
                ${meal.items
                  .map(
                    (it) =>
                      `<div class="meal-breakdown-row"><span>${esc(it.name)}（${esc(it.portion)}）</span><strong>${it.calories} kcal</strong></div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <p class="muted-sm" style="margin:0;">${esc(meal.comment)}</p>
        <div class="btn-row">
          <button type="button" class="soft-btn sm" id="btn-inline-rhythm">今日 16 项全营养账本</button>
          <button type="button" class="soft-btn sm" data-tab="walk">饭后出去走走</button>
        </div>
      </div>
    </div>`;
}

async function handleSubmitSnapMeal() {
  const errEl = $('#snap-error');
  const submitBtn = $('#btn-submit-snap-meal');
  const note = $('#snap-meal-note').value.trim();
  errEl.classList.add('hidden');

  if (!snapMealImageFull && !note) {
    errEl.textContent = '请先拍一张吃饭的照片，或直接输入这顿吃了什么';
    errEl.classList.remove('hidden');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = '正在识图计算卡路里…';
  setPetMood('busy', '正在看你的饭盘估算热量和三大营养素…');

  try {
    const res = await analyzeMealPhoto({
      imageDataUrl: snapMealImageFull,
      note,
      mealType: snapMealType,
      aiSettings: state.settings.ai,
    });
    const thumb = snapMealImageFull ? await createThumbFromDataUrl(snapMealImageFull, 360, 0.72) : '';
    const savedMeal = { ...res.meal, thumb };

    const log = ensureTodayLog(state);
    log.meals.unshift(savedMeal);
    saveState(state);

    $('#modal-snap-meal').classList.add('hidden');
    const updatedStats = getTodayStats();
    const calGoal = state.settings.calorieGoalKcal || 1800;

    chatMessages.push({
      role: 'user',
      text: `记录${savedMeal.mealType}：${note || savedMeal.mealName}${snapMealImageFull ? '（已附实拍照片）' : ''}`,
    });
    chatMessages.push({
      role: 'agent',
      traceSummary: `${res.mode === 'vlm' ? 'AI 视觉识别完成' : '营养词典估算完成'} · 本餐 ${savedMeal.totalCalories} kcal · 今日累计 ${updatedStats.caloriesKcal}/${calGoal} kcal`,
      traceDetail: res.reasoning || `逐项拆解 ${savedMeal.items?.length || 1} 项食物并自动汇总到今日热量与营养账本。`,
      text: `已记入今日饮食账本！这顿约 ${savedMeal.totalCalories} kcal（今日总计 ${updatedStats.caloriesKcal} / ${calGoal} kcal），${savedMeal.comment}`,
      html: buildMealResultCardHtml(savedMeal),
    });

    setPetMood('happy', `已记入 ${savedMeal.totalCalories}kcal，今日共 ${updatedStats.caloriesKcal}kcal`);
    switchTab('today');
    showToast(`已记入本餐 ${savedMeal.totalCalories} kcal`);
  } catch (err) {
    errEl.textContent = `识别失败：${err.message || '请补充菜名文字或检查模型配置'}`;
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '开始识别并记入今日';
  }
}

// --- Walk Map ("出去走走" · 大溜理论) ---
function renderWalkTab() {
  const canvas = $('#walk-map-canvas');
  if (canvas && !walkMap) {
    walkMap = new WalkMapView(canvas);
    window.addEventListener('resize', () => walkMap?.resize());
  }
  requestAnimationFrame(() => walkMap?.resize());

  const chipsEl = $('#walk-nearby-chips');
  if (chipsEl && !chipsEl.children.length) {
    chipsEl.innerHTML = MAP_WALK_PRESETS.map(
      (p) =>
        `<button type="button" class="soft-btn sm" data-map-nearby="${esc(p.keyword)}">${esc(p.label)} ↗</button>`
    ).join('');
  }

  updateWalkMetricsUI();
  if (!walkMap?.userPos) {
    locateUserOnMap(false);
  }
}

function updateWalkMetricsUI() {
  const log = ensureTodayLog(state);
  const todayTotal = Math.round((log.walkMeters || 0) + (walkActive ? walkLiveMeters : 0));
  const distStr = walkLiveMeters >= 1000 ? `${(walkLiveMeters / 1000).toFixed(2)} km` : `${Math.round(walkLiveMeters)} m`;
  const todayStr = todayTotal >= 1000 ? `${(todayTotal / 1000).toFixed(2)} km` : `${todayTotal} m`;
  const elapsedSec = walkActive ? Math.floor((Date.now() - walkStartTime) / 1000) : 0;
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const liveKcal = Math.round(walkLiveMeters * 0.058 + (elapsedSec / 60) * 1.6);

  const dEl = $('#walk-live-dist');
  if (dEl) dEl.textContent = distStr;
  const tEl = $('#walk-live-time');
  if (tEl) tEl.textContent = `${mm}:${ss}`;
  const kEl = $('#walk-live-kcal');
  if (kEl) kEl.textContent = `${liveKcal} kcal`;
  const tdEl = $('#walk-today-total');
  if (tdEl) tdEl.textContent = todayStr;

  const btn = $('#btn-walk-toggle');
  if (btn) {
    btn.classList.toggle('walking', walkActive);
    btn.textContent = walkActive ? '结束本次散步并保存消耗' : '开始饭后散步（15分钟控糖助眠）';
  }
}

async function refreshWalkAirBanner(lat, lng) {
  const air = await fetchLiveAirAndWeather(lat, lng);
  if (air?.ok && air.pm25 != null) {
    const tempPart = air.temp != null ? `${air.temp}°C · ` : '';
    $('#walk-gps-text').textContent = `${tempPart}PM2.5 ${air.pm25}（${air.grade}）· ${air.advice}`;
  }
}

function locateUserOnMap(showFeedback = true) {
  if (!navigator.geolocation) {
    refreshWalkAirBanner(31.2135, 121.4185);
    return;
  }
  $('#walk-gps-text').textContent = '正在获取实时 GPS 与空气质量…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const gcj = wgs84ToGcj02(pos.coords.latitude, pos.coords.longitude);
      walkMap?.setUserPosition(gcj.lat, gcj.lng, true);
      refreshWalkAirBanner(pos.coords.latitude, pos.coords.longitude);
      if (showFeedback) showToast('已定位并同步当地实时 PM2.5 与气温');
    },
    () => {
      refreshWalkAirBanner(31.2135, 121.4185);
      if (showFeedback) showToast('未获取 GPS 权限，已显示默认区域实时空气质量');
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
  );
}

function toggleWalkSession() {
  hapticTap('Medium');
  if (!walkActive) {
    walkActive = true;
    walkStartTime = Date.now();
    walkPoints = [];
    walkLiveMeters = 0;
    walkMap?.setPath([]);
    $('#walk-gps-text').textContent = '散步追踪中 · 走出门晒晒太阳、放松大脑';

    if (navigator.geolocation) {
      walkWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          const gcj = wgs84ToGcj02(pos.coords.latitude, pos.coords.longitude);
          if (walkPoints.length) {
            const prev = walkPoints[walkPoints.length - 1];
            const d = haversineMeters(prev.lat, prev.lng, gcj.lat, gcj.lng);
            if (d >= 3 && d < 120) {
              walkLiveMeters += d;
              walkPoints.push(gcj);
            }
          } else {
            walkPoints.push(gcj);
          }
          walkMap?.setUserPosition(gcj.lat, gcj.lng, true);
          walkMap?.setPath(walkPoints);
          updateWalkMetricsUI();
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    }

    walkTimerId = setInterval(updateWalkMetricsUI, 1000);
    updateWalkMetricsUI();
    showToast('开始记录本次散步轨迹');
    return;
  }

  // Stop & Save walk
  walkActive = false;
  if (walkWatchId != null && navigator.geolocation) {
    navigator.geolocation.clearWatch(walkWatchId);
    walkWatchId = null;
  }
  clearInterval(walkTimerId);

  const mins = Math.max(1, Math.round((Date.now() - walkStartTime) / 60000));
  const meters = Math.round(walkLiveMeters || mins * 70);
  const kcal = Math.max(15, Math.round(meters * 0.058 + mins * 1.4));

  const log = ensureTodayLog(state);
  log.walkMeters = (log.walkMeters || 0) + meters;
  log.walkMinutes = (log.walkMinutes || 0) + mins;
  log.walkKcal = (log.walkKcal || 0) + kcal;
  log.walks.unshift({ id: `w-${Date.now()}`, meters, mins, kcal, at: new Date().toISOString() });
  saveState(state);

  $('#walk-gps-text').textContent = `本次散步完成：${meters}m · ${mins}分钟 · 消耗约 ${kcal} kcal`;
  updateWalkMetricsUI();
  updateNavBadges();
  setPetMood('happy', `散步 ${mins} 分钟消耗 ${kcal}kcal，今晚一定更好睡！`);
  showToast(`已保存本次散步：${meters}m，消耗 ${kcal} kcal`);
}

function logQuickWalk15() {
  hapticTap('Light');
  const log = ensureTodayLog(state);
  log.walkMeters = (log.walkMeters || 0) + 1200;
  log.walkMinutes = (log.walkMinutes || 0) + 15;
  log.walkKcal = (log.walkKcal || 0) + 85;
  log.walks.unshift({ id: `w-${Date.now()}`, meters: 1200, mins: 15, kcal: 85, at: new Date().toISOString() });
  saveState(state);
  updateWalkMetricsUI();
  updateNavBadges();
  renderToday();
  setPetMood('happy', '饭后散步 15 分钟已记入，血糖更稳、睡眠更深');
  showToast('已记入 15 分钟散步（1.2km · 消耗 85 kcal）');
}

function renderStudio() {
  $('#ai-base-url').value = state.settings.ai?.baseUrl || '';
  $('#ai-model').value = state.settings.ai?.model || 'deepseek-chat';
  $('#ai-api-key').value = state.settings.ai?.apiKey || '';
  $('#ai-use-proxy').checked = state.settings.ai?.useProxy !== false;

  $('#goal-nickname').value = state.settings.nickname || '大睡理论践行者';
  $('#goal-bedtime').value = state.settings.bedtime || '23:00';
  $('#goal-gap').value = state.settings.dinnerGapHours || 3;
  $('#goal-calories').value = state.settings.calorieGoalKcal || 1800;
  $('#goal-water').value = state.settings.waterGoalMl || 2000;
  $('#goal-veggie').value = state.settings.veggieGoalG || 400;
  $('#goal-protein').value = state.settings.proteinGoalG || 70;

  const sel = $('#poster-recipe-select');
  sel.innerHTML = state.recipes.map((r) => `<option value="${esc(r.id)}">${esc(r.title)}</option>`).join('');
  if (posterRecipeId && state.recipes.some((r) => r.id === posterRecipeId)) sel.value = posterRecipeId;
  else if (state.recipes[0]) { posterRecipeId = state.recipes[0].id; sel.value = posterRecipeId; }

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
    renderDailyReportPoster(canvas, {
      state,
      rhythm,
      todayStats: stats,
      streak: computeSleepStreak(state),
      todayDinner: stats.todayDinner,
    });
  } else {
    const recipe = state.recipes.find((r) => r.id === posterRecipeId) || state.recipes[0];
    if (recipe) renderRecipeCardPoster(canvas, recipe);
  }
}

function openRecipeDetail(recipeId) {
  const recipe = findRecipeById(recipeId);
  if (!recipe) return;
  activeDetailRecipeId = recipe.id;
  activeDetailServings = recipe.servings || 2;
  renderRecipeDetailModal();
  $('#modal-recipe').classList.remove('hidden');
}

function renderRecipeDetailModal() {
  const recipe = findRecipeById(activeDetailRecipeId);
  if (!recipe) return;
  const ratio = activeDetailServings / Math.max(1, recipe.servings || 2);

  $('#recipe-detail-body').innerHTML = `
    <div class="detail-hero-photo">
      <img src="${esc(recipe.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(recipe.title)}" />
      <div class="detail-hero-overlay">
        <div class="detail-hero-top">
          <label class="photo-change-btn">
            ${ICONS.camera(14)} 换成品实拍图
            <input type="file" id="input-recipe-cover" accept="image/*" hidden />
          </label>
          <button class="icon-btn" style="background:rgba(14,18,28,0.62);color:#fff" data-close-modal="modal-recipe" aria-label="关闭">${ICONS.close(18)}</button>
        </div>
        <div class="detail-hero-bottom">
          <h3>${esc(recipe.title)}</h3>
          <p>${esc(recipe.subtitle || '')} · ${esc(recipe.source || '自建')}</p>
        </div>
      </div>
    </div>

    <div class="detail-meta-strip">
      <span class="detail-pill">大睡 ${'★'.repeat(recipe.sleepScore || 4)}${'☆'.repeat(5 - (recipe.sleepScore || 4))}</span>
      <span class="detail-pill">${recipe.cookMinutes} 分钟</span>
      <span class="detail-pill">蔬菜 ${Math.round((recipe.veggieGrams || 0) * ratio)}g</span>
      <span class="detail-pill">蛋白 ${Math.round((recipe.proteinGrams || 0) * ratio)}g</span>
      <span class="detail-pill">${Math.round((recipe.calories || 360) * ratio)} kcal</span>
    </div>

    <div class="detail-sleep-box">
      <strong>大睡食堂体检：</strong>${esc(recipe.sleepTip || '清淡易消化，适合作为大睡晚餐。')}
    </div>

    <div class="serving-bar">
      <strong>食材清单（实时按人数换算）</strong>
      <div class="serving-controls">
        <button class="icon-btn" style="width:28px;height:28px;" id="btn-servings-minus">−</button>
        <strong>${activeDetailServings} 人份</strong>
        <button class="icon-btn" style="width:28px;height:28px;" id="btn-servings-plus">+</button>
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

    <strong style="font-size:0.88rem;">做法步骤</strong>
    <ol class="detail-steps">
      ${(recipe.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}
    </ol>

    <div class="rewrite-box">
      <strong style="font-size:0.85rem;">AI 一键魔改此菜谱</strong>
      <div class="rewrite-grid">
        ${REWRITE_MODES.map(
          (m) => `<button type="button" class="rewrite-btn" data-rewrite-mode="${m.id}"><strong>${esc(m.label.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+\s*/, ''))}</strong><span>${esc(m.desc)}</span></button>`
        ).join('')}
      </div>
    </div>

    <div class="btn-row" style="justify-content: space-between;">
      <div class="btn-row">
        <button class="accent-btn sm" id="btn-start-cook">开始沉浸做菜</button>
        <button class="soft-btn sm" id="btn-detail-poster">一图流海报</button>
        <button class="soft-btn sm" id="btn-detail-to-dinner">排进今晚</button>
      </div>
      <button class="danger-btn sm" id="btn-delete-recipe">删除</button>
    </div>
  `;
}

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
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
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
  $('#btn-cook-next').textContent = cookStepIndex >= steps.length - 1 ? '完成出锅' : '下一步';

  const matches = [...stepText.matchAll(/(\d+)\s*(分钟|分|秒)/g)];
  $('#cook-timers').innerHTML = matches
    .map((m, i) => {
      const val = Number(m[1]);
      const secs = m[2].startsWith('分') ? val * 60 : val;
      return `<button type="button" class="timer-btn" data-timer-secs="${secs}" data-timer-idx="${i}">启动 ${val}${m[2]}倒计时</button>`;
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
          <strong style="font-size:0.88rem;">${esc(r.title)}</strong>
          <div class="muted-sm" style="margin:0;">${r.cookMinutes}分钟 · 大睡 ${'★'.repeat(r.sleepScore)} · 菜${r.veggieGrams || 0}g</div>
        </div>
        <button class="accent-btn sm" data-confirm-pick="${esc(r.id)}">选择</button>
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
  showToast(style === 'muscle' ? '已按薄肌高蛋白排满 7 天' : '已按大睡轻晚餐排满 7 天');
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
  submitBtn.textContent = '整理中…';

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
    showToast(`已整理「${result.recipe.title}」`);
  } catch (err) {
    errEl.textContent = err.message || '解析失败';
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '立即整理';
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
  const act = $('#a11y-action-label');
  const navPill = $('#nav-a11y-dot');
  if (!dot || !txt || !act) return;

  if (status.webOnly) {
    dot.classList.remove('ready');
    txt.textContent = '原生无障碍点外卖（Android App 专享）';
    act.textContent = '';
    return;
  }

  if (status.accessibilityEnabled) {
    dot.classList.add('ready');
    const plats = (status.installedPlatforms || []).length;
    const llmTag = state.settings.ai?.apiKey ? 'AI看屏' : '零Key极速';
    txt.textContent = `自动点外卖就绪 · ${plats}平台 · ${llmTag} · 付款前停手`;
    act.textContent = '设置';
    if (navPill) navPill.textContent = '自动点单';
  } else {
    dot.classList.remove('ready');
    txt.textContent = '开启无障碍后，可一键自动点外卖到付款页';
    act.textContent = '去开启';
    if (navPill) navPill.textContent = '待授权';
  }
}

function startVoiceDictation() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $('#btn-voice-input');
  if (!SpeechRec) {
    showToast('当前浏览器不支持网页听写，可用系统键盘语音输入');
    return;
  }
  const rec = new SpeechRec();
  rec.lang = 'zh-CN';
  rec.interimResults = false;
  micBtn.classList.add('listening');
  setPetMood('busy', '正在听你说，想吃什么尽管讲…');
  rec.onresult = (ev) => {
    const transcript = ev.results?.[0]?.[0]?.transcript || '';
    if (transcript) {
      $('#agent-prompt-input').value = transcript;
      handleAgentMessage(transcript);
    }
  };
  rec.onerror = () => showToast('未识别到语音，请再试一次');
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

    const quickPrompt = e.target.closest('[data-quick-prompt]');
    if (quickPrompt) {
      handleAgentMessage(quickPrompt.dataset.quickPrompt);
      return;
    }

    if (e.target.id === 'btn-inline-rhythm') {
      $('#modal-rhythm').classList.remove('hidden');
      return;
    }
    if (e.target.id === 'btn-inline-copy-grocery') {
      const text = formatGroceryForWeChat(buildGroceryList(state, getWeekDates().map((d) => d.key)));
      navigator.clipboard?.writeText(text).then(() => showToast('已复制买菜清单，快发微信吧'));
      return;
    }

    const waterBtn = e.target.closest('[data-add-water]');
    if (waterBtn) {
      hapticTap('Light');
      const add = Number(waterBtn.dataset.addWater);
      const log = ensureTodayLog(state);
      log.waterMl = (log.waterMl || 0) + add;
      saveState(state);
      const left = Math.max(0, (state.settings.waterGoalMl || 2000) - log.waterMl);
      setPetMood('happy', left === 0 ? '强者喝大水！今日 2L 目标已达标' : `+${add}ml，离今日大水还差 ${left}ml`);
      renderToday();
      showToast(left === 0 ? '今日大水目标达成！' : `+${add}ml（今日累计 ${log.waterMl}ml）`);
      return;
    }

    const vegBtn = e.target.closest('[data-add-veggie]');
    if (vegBtn) {
      hapticTap('Light');
      const add = Number(vegBtn.dataset.addVeggie);
      const log = ensureTodayLog(state);
      log.extraVeggieG = (log.extraVeggieG || 0) + add;
      saveState(state);
      setPetMood('happy', `+${add}g 大菜，精力与肠道拉满`);
      renderToday();
      showToast(`+${add}g 蔬菜已记录`);
      return;
    }

    const proBtn = e.target.closest('[data-add-protein]');
    if (proBtn) {
      hapticTap('Light');
      const add = Number(proBtn.dataset.addProtein);
      const log = ensureTodayLog(state);
      log.extraProteinG = (log.extraProteinG || 0) + add;
      saveState(state);
      setPetMood('happy', `+${add}g 优质蛋白，薄肌稳了`);
      renderToday();
      showToast(`+${add}g 蛋白质已记录`);
      return;
    }

    const autoOrderBtn = e.target.closest('[data-auto-order]');
    if (autoOrderBtn) {
      hapticTap('Heavy');
      const platform = PLATFORM_OPTIONS[selectedPlatformIdx]?.id || 'meituan';
      const keyword = autoOrderBtn.dataset.keyword || '';
      const dishName = autoOrderBtn.dataset.dish || keyword;
      const orderNote = autoOrderBtn.dataset.note || '少油少盐免辣';
      const budget = BUDGET_OPTIONS[selectedBudgetIdx] || 35;

      setPetMood('busy', `正在拉起${PLATFORM_OPTIONS[selectedPlatformIdx].label}自动点单…`);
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
          showToast('请在「已下载的应用」开启「大睡食堂 · 自动点外卖 Agent」');
          openTakeoutAccessibilitySettings();
        } else {
          showToast(res?.message || '已触发自动点单');
        }
      });
      return;
    }

    const launchBtn = e.target.closest('[data-launch-platform]');
    if (launchBtn) {
      hapticTap('Medium');
      const plat = DELIVERY_PLATFORMS.find((p) => p.id === launchBtn.dataset.launchPlatform);
      const kw = launchBtn.dataset.keyword || '';
      const note = launchBtn.dataset.note || '';
      navigator.clipboard?.writeText(`${kw}\n${note}`).catch(() => {});
      if (plat) {
        openExternalDeliveryApp(plat, kw);
        showToast(`已复制防坑备注，正在打开${plat.name}`);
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
      setPetMood('happy', `已记下今晚的${name.slice(0, 8)}`);
      renderToday();
      showToast(`已记入今日外卖（+${veg}g 蔬菜 / +${pro}g 蛋白）`);
      return;
    }

    const assignDinnerBtn = e.target.closest('[data-assign-today-dinner]');
    if (assignDinnerBtn) {
      const todayKey = getTodayKey();
      state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: assignDinnerBtn.dataset.assignTodayDinner };
      saveState(state);
      setPetMood('happy', '今晚晚餐定啦，买菜清单已同步');
      renderToday();
      showToast('已排进今晚晚餐');
      return;
    }

    const openRec = e.target.closest('[data-open-recipe]');
    if (openRec) { openRecipeDetail(openRec.dataset.openRecipe); return; }

    const filterChip = e.target.closest('[data-tag]');
    if (filterChip) {
      activeTag = filterChip.dataset.tag;
      recipeDisplayLimit = 24;
      $$('[data-tag]').forEach((b) => b.classList.toggle('active', b === filterChip));
      renderRecipes();
      return;
    }

    if (e.target.id === 'btn-load-more-recipes') {
      recipeDisplayLimit += 24;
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
      showToast('排菜已更新');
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

    // Delete logged meal photo record
    const delMealBtn = e.target.closest('[data-del-meal]');
    if (delMealBtn) {
      const log = ensureTodayLog(state);
      log.meals = (log.meals || []).filter((m) => m.id !== delMealBtn.dataset.delMeal);
      saveState(state);
      renderToday();
      showToast('已删除该条饮食记录');
      return;
    }

    // Snap Meal modal controls
    const mealTypeBtn = e.target.closest('[data-meal-type]');
    if (mealTypeBtn) {
      snapMealType = mealTypeBtn.dataset.mealType;
      $$('#snap-meal-type-seg [data-meal-type]').forEach((b) => b.classList.toggle('active', b === mealTypeBtn));
      return;
    }
    const snapSampleBtn = e.target.closest('[data-snap-sample]');
    if (snapSampleBtn) {
      $('#snap-meal-note').value = snapSampleBtn.dataset.snapSample;
      return;
    }

    // Nearby map launch chips
    const nearbyBtn = e.target.closest('[data-map-nearby]');
    if (nearbyBtn) {
      hapticTap('Light');
      openNearbyInMapApp(nearbyBtn.dataset.mapNearby, 'amap');
      showToast(`正在打开高德地图搜索「${nearbyBtn.dataset.mapNearby}」…`);
      return;
    }

    const sampleBtn = e.target.closest('[data-sample]');
    if (sampleBtn) {
      const s = SAMPLE_IMPORT_TEXTS[sampleBtn.dataset.sample];
      if (s) $('#import-text-input').value = s.text;
      return;
    }
    const fridgeSampleBtn = e.target.closest('[data-fridge-sample]');
    if (fridgeSampleBtn) { $('#import-fridge-input').value = fridgeSampleBtn.dataset.fridgeSample; return; }

    const posterTypeBtn = e.target.closest('[data-poster-type]');
    if (posterTypeBtn) { posterType = posterTypeBtn.dataset.posterType; renderStudio(); return; }

    if (e.target.id === 'btn-servings-minus') { activeDetailServings = Math.max(1, activeDetailServings - 1); renderRecipeDetailModal(); return; }
    if (e.target.id === 'btn-servings-plus') { activeDetailServings = Math.min(12, activeDetailServings + 1); renderRecipeDetailModal(); return; }
    if (e.target.id === 'btn-start-cook') { const r = findRecipeById(activeDetailRecipeId); if (r) startCookMode(r); return; }
    if (e.target.id === 'btn-detail-poster') {
      const r = findRecipeById(activeDetailRecipeId);
      if (r && !state.recipes.some((x) => x.id === r.id)) { state.recipes.unshift(r); saveState(state); }
      posterType = 'recipe'; posterRecipeId = activeDetailRecipeId; $('#modal-recipe').classList.add('hidden'); switchTab('studio'); return;
    }
    if (e.target.id === 'btn-detail-to-dinner') {
      const todayKey = getTodayKey();
      state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: activeDetailRecipeId };
      saveState(state);
      $('#modal-recipe').classList.add('hidden');
      renderToday();
      showToast('已排进今晚晚餐');
      return;
    }
    if (e.target.id === 'btn-delete-recipe') {
      if (state.recipes.length <= 1) return showToast('至少保留一道菜谱');
      state.recipes = state.recipes.filter((x) => x.id !== activeDetailRecipeId);
      saveState(state);
      $('#modal-recipe').classList.add('hidden');
      renderRecipes();
      updateNavBadges();
      showToast('已删除菜谱');
      return;
    }

    const rewriteBtn = e.target.closest('[data-rewrite-mode]');
    if (rewriteBtn) {
      const recipe = findRecipeById(activeDetailRecipeId);
      if (!recipe) return;
      rewriteBtn.disabled = true;
      showToast('正在魔改菜谱…');
      rewriteRecipe({ recipe, modeId: rewriteBtn.dataset.rewriteMode, aiSettings: state.settings.ai })
        .then((res) => {
          state.recipes.unshift(res.recipe);
          saveState(state);
          activeDetailRecipeId = res.recipe.id;
          activeDetailServings = res.recipe.servings || 2;
          renderRecipeDetailModal();
          renderRecipes();
          updateNavBadges();
          showToast(`已生成「${res.recipe.title}」`);
        })
        .catch((err) => showToast(`改写失败：${err.message}`))
        .finally(() => { rewriteBtn.disabled = false; });
      return;
    }

    const timerBtn = e.target.closest('[data-timer-secs]');
    if (timerBtn && !timerBtn.classList.contains('running')) {
      let left = Number(timerBtn.dataset.timerSecs);
      timerBtn.classList.add('running');
      const tick = () => {
        timerBtn.textContent = `剩余 ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
      };
      tick();
      const iv = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(iv);
          timerBtn.classList.remove('running');
          timerBtn.textContent = '时间到！';
          showToast('烹饪计时结束');
        } else tick();
      }, 1000);
      cookTimerIntervals.push(iv);
    }
  });

  document.addEventListener('change', (e) => {
    const key = e.target.dataset?.toggleGrocery;
    if (key) { state.groceryChecked[key] = e.target.checked; saveState(state); renderGrocery(); return; }
    if (e.target.id === 'input-recipe-cover' && activeDetailRecipeId) {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const r = state.recipes.find((x) => x.id === activeDetailRecipeId);
        if (r) { r.image = String(reader.result); saveState(state); renderRecipeDetailModal(); renderRecipes(); showToast('已更新成品实拍图'); }
      };
      reader.readAsDataURL(file);
    }
  });

  // Topbar & Drawer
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
    setPetMood('happy', '新对话就绪，今天想怎么吃好睡好？', 'quote');
  });

  // Platform & Budget clean cycler pills
  $('#btn-cycle-platform').addEventListener('click', () => {
    hapticTap('Light');
    selectedPlatformIdx = (selectedPlatformIdx + 1) % PLATFORM_OPTIONS.length;
    $('#platform-pill-label').textContent = PLATFORM_OPTIONS[selectedPlatformIdx].label;
    showToast(`自动点外卖平台已切至：${PLATFORM_OPTIONS[selectedPlatformIdx].label}`);
  });
  $('#btn-cycle-budget').addEventListener('click', () => {
    hapticTap('Light');
    selectedBudgetIdx = (selectedBudgetIdx + 1) % BUDGET_OPTIONS.length;
    $('#budget-pill-label').textContent = `¥${BUDGET_OPTIONS[selectedBudgetIdx]}`;
  });

  // Capybara Pet interactions
  $('#capy-pet').addEventListener('click', () => {
    hapticTap('Light');
    const now = Date.now();
    petTapTimestamps = [...petTapTimestamps.filter((t) => now - t < 1100), now];
    if (petTapTimestamps.length >= 3) {
      petTapTimestamps = [];
      setPetMood('happy', '哈哈好痒！别挠啦快喝口大水早点睡', 'water');
    } else {
      const q = BIG_THEORY_QUOTES[Math.floor(Math.random() * BIG_THEORY_QUOTES.length)];
      setPetMood('happy', q, 'quote');
    }
  });
  $('#pet-bubble').addEventListener('click', () => {
    if (petBubbleAction === 'water') document.querySelector('[data-add-water="250"]')?.click();
    else if (petBubbleAction === 'takeout') handleAgentMessage('太累了帮我点一份大睡友好外卖');
    else if (petBubbleAction === 'recipes') switchTab('recipes');
    else if (petBubbleAction === 'grocery') switchTab('grocery');
    else $('#modal-rhythm').classList.remove('hidden');
  });

  // Composer form & auto-grow textarea
  const promptInput = $('#agent-prompt-input');
  promptInput.addEventListener('input', () => {
    promptInput.style.height = 'auto';
    promptInput.style.height = `${Math.min(104, promptInput.scrollHeight)}px`;
  });
  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#agent-form').requestSubmit();
    }
  });
  $('#agent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = promptInput.value.trim();
    promptInput.value = '';
    promptInput.style.height = 'auto';
    handleAgentMessage(val || '帮我推荐今晚吃什么（大睡友好）');
  });

  $('#btn-composer-snap').addEventListener('click', openSnapMealModal);
  $('#btn-starter-snap-meal').addEventListener('click', openSnapMealModal);
  $('#btn-sheet-snap-meal').addEventListener('click', () => {
    $('#modal-rhythm').classList.add('hidden');
    openSnapMealModal();
  });
  $('#btn-vital-calories').addEventListener('click', () => $('#modal-rhythm').classList.remove('hidden'));
  $('#btn-submit-snap-meal').addEventListener('click', handleSubmitSnapMeal);

  $('#snap-meal-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      snapMealImageFull = await compressImageFile(file, 960, 0.78);
      const preview = $('#snap-meal-preview');
      preview.src = snapMealImageFull;
      preview.classList.remove('hidden');
      $('#snap-upload-empty').classList.add('hidden');
    } catch (err) {
      showToast(err.message || '图片处理失败');
    }
  });

  // Walk map controls
  $('#btn-map-locate').addEventListener('click', () => locateUserOnMap(true));
  $('#btn-map-zoom-in').addEventListener('click', () => walkMap?.zoomBy(1));
  $('#btn-map-zoom-out').addEventListener('click', () => walkMap?.zoomBy(-1));
  $('#btn-walk-toggle').addEventListener('click', toggleWalkSession);
  $('#btn-walk-quick-15').addEventListener('click', logQuickWalk15);

  $('#btn-composer-import').addEventListener('click', () => openImportModal('text'));
  $('#btn-voice-input').addEventListener('click', startVoiceDictation);

  $('#btn-vital-sleep').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    if (!log.dinnerDone) {
      log.dinnerDone = true;
      setPetMood('happy', '晚饭已提前封筷，胃今天准时下班');
      showToast('已记录今晚封筷');
    } else {
      log.sleepReady = !log.sleepReady;
      setPetMood('happy', log.sleepReady ? '晚安，把明天的卷留给 AI' : '记得 23 点前关灯哦');
      showToast(log.sleepReady ? '已记录大睡打卡' : '已取消大睡打卡');
    }
    saveState(state);
    renderToday();
  });

  $('#btn-theme-toggle').addEventListener('click', toggleTheme);
  $('#btn-theme-toggle-settings').addEventListener('click', toggleTheme);
  $('#btn-quick-import').addEventListener('click', () => { closeDrawer(); openImportModal('text'); });
  $('#btn-open-import-main').addEventListener('click', () => openImportModal('text'));
  $('#btn-submit-import').addEventListener('click', handleSubmitImport);

  const openA11y = async () => {
    hapticTap('Medium');
    const ok = await openTakeoutAccessibilitySettings();
    showToast(ok ? '请在「已下载的应用」开启「大睡食堂 · 自动点外卖 Agent」' : '请在 Android 原生 App 内开启无障碍权限');
  };
  $('#btn-grant-a11y').addEventListener('click', openA11y);
  $('#btn-grant-a11y-settings').addEventListener('click', openA11y);

  $('#bedtime-input').addEventListener('change', (e) => {
    state.settings.bedtime = e.target.value || '23:00';
    saveState(state);
    renderToday();
    showToast(`目标大睡已设为 ${state.settings.bedtime}`);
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
    showToast(log.dinnerDone ? '今晚已封筷' : '已取消封筷');
  });
  $('#btn-checkin-sleep').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    log.sleepReady = !log.sleepReady;
    saveState(state);
    renderToday();
    showToast(log.sleepReady ? '晚安，已记录大睡打卡' : '已取消大睡打卡');
  });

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
    navigator.clipboard?.writeText(text).then(() => showToast('已复制买菜清单，快去微信粘贴'));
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
    showToast(mode === 'download' ? '高清海报已保存' : '已唤起系统分享面板');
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
    showToast('AI 大脑配置已保存，首页对话与看屏点外卖已激活！');
  });
  $('#btn-parse-env').addEventListener('click', () => {
    const raw = $('#ai-env-paste')?.value || '';
    const baseMatch = raw.match(/(?:LLM_API_BASE|OPENAI_BASE_URL|API_BASE)\s*=\s*([^\s#]+)/i);
    const keyMatch = raw.match(/(?:LLM_API_KEY|OPENAI_API_KEY|API_KEY)\s*=\s*([^\s#]+)/i);
    const modelMatch = raw.match(/(?:LLM_CHAT_MODEL|LLM_FAST_MODEL|OPENAI_MODEL|MODEL)\s*=\s*([^\s#]+)/i);
    if (!baseMatch && !keyMatch && !modelMatch) {
      showToast('未识别到 LLM_API_BASE / LLM_API_KEY / LLM_CHAT_MODEL');
      return;
    }
    if (baseMatch) $('#ai-base-url').value = baseMatch[1].replace(/^["']|["']$/g, '');
    if (keyMatch) $('#ai-api-key').value = keyMatch[1].replace(/^["']|["']$/g, '');
    if (modelMatch) $('#ai-model').value = modelMatch[1].replace(/^["']|["']$/g, '');
    $('#ai-settings-form').requestSubmit();
  });
  $('#btn-fill-volc').addEventListener('click', () => {
    $('#ai-base-url').value = 'https://ark.cn-beijing.volces.com/api/coding/v3';
    $('#ai-model').value = 'deepseek-v4-pro';
    showToast('已填入火山方舟 DeepSeek V4 Pro (671B) 旗舰模板');
  });
  $('#btn-fill-deepseek').addEventListener('click', () => {
    $('#ai-base-url').value = 'https://generativelanguage.googleapis.com/v1beta/openai';
    $('#ai-model').value = 'gemini-2.5-pro';
    showToast('已填入 Google Gemini 2.5 Pro 旗舰模板（兼容 OpenAI 格式）');
  });
  $('#btn-fill-ollama').addEventListener('click', () => { $('#ai-base-url').value = 'http://127.0.0.1:11434/v1'; $('#ai-model').value = 'qwen2.5:7b'; $('#ai-api-key').value = 'ollama'; showToast('已填入本地 Ollama 模板'); });

  $('#goals-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.nickname = $('#goal-nickname').value.trim() || '大睡理论践行者';
    state.settings.bedtime = $('#goal-bedtime').value || '23:00';
    state.settings.dinnerGapHours = Math.max(2, Math.min(5, Number($('#goal-gap').value) || 3));
    state.settings.calorieGoalKcal = Math.max(1000, Number($('#goal-calories').value) || 1800);
    state.settings.waterGoalMl = Math.max(1000, Number($('#goal-water').value) || 2000);
    state.settings.veggieGoalG = Math.max(150, Number($('#goal-veggie').value) || 400);
    state.settings.proteinGoalG = Math.max(30, Number($('#goal-protein').value) || 70);
    saveState(state);
    renderToday();
    drawPoster();
    showToast('个人作息与营养目标已保存');
  });

  $('#btn-export-md').addEventListener('click', () => {
    downloadTextFile(`大睡食堂菜谱库-${getTodayKey()}.md`, exportRecipesAsMarkdown(state.recipes), 'text/markdown;charset=utf-8');
    showToast('已导出 Markdown 菜谱库');
  });
  $('#btn-export-json').addEventListener('click', () => {
    const clean = structuredClone(state);
    if (clean.settings?.ai) clean.settings.ai.apiKey = '';
    downloadTextFile(`dashui-kitchen-backup-${getTodayKey()}.json`, JSON.stringify(clean, null, 2), 'application/json');
    showToast('已导出 JSON 备份');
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
        showToast('备份导入成功');
      } catch (err) { showToast(`导入失败：${err.message}`); }
    };
    reader.readAsText(file);
  });
  $('#btn-copy-agent-curl').addEventListener('click', () => {
    const cmd = `curl -X POST ${location.origin}/api/agent/decide -H "Content-Type: application/json" -d '{"bedtime":"23:00","mode":"takeout","budget":35,"note":"加班太累想喝热汤补蛋白"}'`;
    navigator.clipboard?.writeText(cmd).then(() => showToast('已复制 Agent API 命令'));
  });
  $('#btn-reset-demo').addEventListener('click', () => {
    state = resetToDefaultState();
    chatMessages = [];
    applyTheme();
    renderToday();
    renderStudio();
    showToast('已重置示例数据');
  });

  $('#btn-exit-cook').addEventListener('click', stopCookMode);
  $('#btn-cook-prev').addEventListener('click', () => { if (cookStepIndex > 0) { cookStepIndex--; renderCookStep(); } });
  $('#btn-cook-next').addEventListener('click', () => {
    if (!cookRecipe) return;
    if (cookStepIndex < cookRecipe.steps.length - 1) { cookStepIndex++; renderCookStep(); }
    else { stopCookMode(); showToast('美味出锅，早点吃完睡大觉'); }
  });
  $('#btn-cook-speak').addEventListener('click', () => {
    if (!cookRecipe || !('speechSynthesis' in window)) return showToast('当前环境不支持语音朗读');
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(cookRecipe.steps[cookStepIndex] || '');
    u.lang = 'zh-CN';
    window.speechSynthesis.speak(u);
  });
}

// Init
hydrateIcons();
applyTheme();
bindEvents();
renderToday();
refreshTakeoutAgentBar();

// Warm-load 313 HowToCook Chinese recipes + 1,661 CFCT6 Chinese food nutrition records in background
loadHowToCookCatalog().then((items) => {
  if (Array.isArray(items) && items.length) {
    openCatalogRecipes = items;
    updateNavBadges();
    if (activeTab === 'recipes') renderRecipes();
  }
});
loadCnFoodDb();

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
