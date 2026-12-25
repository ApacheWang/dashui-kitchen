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
let agentMode = 'auto';
let importMode = 'text';
let importImageDataUrl = null;
let posterType = 'daily';
let posterRecipeId = state.recipes[0]?.id || '';
let activeDetailRecipeId = null;
let activeDetailServings = 2;
let pickerTarget = null; // { dayKey, slot }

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
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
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
  document.documentElement.setAttribute('data-theme', theme);
  syncNativeStatusBar(theme);
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  state.settings.theme = cur === 'dark' ? 'light' : 'dark';
  saveState(state);
  applyTheme();
  showToast(state.settings.theme === 'dark' ? '🌙 已切到深夜大睡护眼模式' : '☀️ 已切到奶油暖米厨房模式');
}

function switchTab(tab) {
  activeTab = tab;
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
  $$('.nav-btn, .mnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (tab === 'today') renderToday();
  if (tab === 'recipes') renderRecipes();
  if (tab === 'plan') renderWeekPlan();
  if (tab === 'grocery') renderGrocery();
  if (tab === 'studio') renderStudio();
}

function updateNavBadges() {
  $('#nav-recipe-count').textContent = String(state.recipes.length);
  const weekKeys = getWeekDates().map((d) => d.key);
  const g = buildGroceryList(state, weekKeys);
  $('#nav-grocery-count').textContent = String(Math.max(0, g.totalToBuy - g.checkedCount));
}

function renderToday() {
  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const streak = computeSleepStreak(state);

  $('#bedtime-input').value = state.settings.bedtime || '23:00';
  $('#hero-phase-badge').textContent = `🌙 ${rhythm.badge}`;
  $('#hero-headline').textContent = rhythm.headline;
  $('#hero-advice').textContent = rhythm.advice;
  $('#sleep-streak-badge').textContent = `🔥 连续践行 ${Math.max(1, streak)} 天`;

  const dayOfYear = Math.floor(Date.now() / 86400000);
  $('#daily-quote').textContent = BIG_THEORY_QUOTES[dayOfYear % BIG_THEORY_QUOTES.length];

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

  const dinnerBtn = $('#btn-checkin-dinner');
  dinnerBtn.classList.toggle('done', stats.dinnerDone);
  dinnerBtn.textContent = stats.dinnerDone ? '✅ 今日已封筷' : '🥢 已放下筷子';

  const sleepBtn = $('#btn-checkin-sleep');
  sleepBtn.classList.toggle('done', stats.sleepReady);
  sleepBtn.textContent = stats.sleepReady ? '✅ 已进入大睡模式' : '💤 准备断电大睡';

  // 4 Big Theories Stats
  const waterGoal = state.settings.waterGoalMl || 2000;
  const veggieGoal = state.settings.veggieGoalG || 400;
  const proteinGoal = state.settings.proteinGoalG || 70;
  const waterPct = Math.min(100, Math.round((stats.waterMl / waterGoal) * 100));
  const veggiePct = Math.min(100, Math.round((stats.veggieG / veggieGoal) * 100));
  const proteinPct = Math.min(100, Math.round((stats.proteinG / proteinGoal) * 100));

  $('#stat-water-text').textContent = `${stats.waterMl} / ${waterGoal} ml`;
  $('#bar-water').style.width = `${waterPct}%`;

  $('#stat-veggie-text').textContent = `${stats.veggieG} / ${veggieGoal} g`;
  $('#bar-veggie').style.width = `${veggiePct}%`;

  $('#stat-protein-text').textContent = `${stats.proteinG} / ${proteinGoal} g`;
  $('#bar-protein').style.width = `${proteinPct}%`;

  const totalScore = Math.round(
    waterPct * 0.25 + veggiePct * 0.25 + proteinPct * 0.25 + (stats.sleepReady || stats.dinnerDone ? 25 : 15)
  );
  $('#stat-score-text').textContent = `人类状态分 ${totalScore} / 100`;

  // AI Engine badge
  const hasKey = Boolean(state.settings.ai?.baseUrl && state.settings.ai?.model);
  $('#agent-engine-badge').textContent = hasKey
    ? `已连接 ${state.settings.ai.model} + 跨外卖直达`
    : '本地极速引擎 + 跨外卖直达';

  renderAgentRecommendation();
  renderTodayMeals(stats);
  updateNavBadges();
}

function renderAgentRecommendation() {
  const rhythm = computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours);
  const stats = getTodayStats();
  const userNote = $('#agent-prompt-input')?.value || '';
  const budget = Number($('#agent-budget-input')?.value) || 35;

  const result = runLocalFoodAgent({
    mode: agentMode,
    budget,
    userNote,
    rhythm,
    todayStats: stats,
    recipes: state.recipes,
    settings: state.settings,
  });

  const showTakeout = result.channel === 'takeout' || result.channel === 'late';
  const cardsHtml = showTakeout
    ? result.topTakeouts
        .map(
          (item) => `
          <div class="agent-rec-card">
            <div class="agent-rec-cover">
              <img src="${esc(item.image || '/assets/takeout-beef-noodle.jpg')}" alt="${esc(item.name)}" loading="lazy" />
              <div class="recipe-cover-scrim"></div>
              <span class="recipe-cover-badge">🌙 大睡 ${'★'.repeat(item.sleepScore)}</span>
              <span class="recipe-cover-time">⏱️ ${item.etaMinutes}分钟 · ${esc(item.budget)}</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(item.name)}</div>
              <div class="agent-rec-meta">
                <span>🥬 蔬菜 ${item.veggieGrams}g</span>
                <span>🥚 蛋白 ${item.proteinGrams}g</span>
                <span>🔥 约 ${item.calories} kcal</span>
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
              >🤖 一键自动点到付款页（付款前自动停手）</button>
              <div class="platform-btns">
                ${DELIVERY_PLATFORMS.map(
                  (p) =>
                    `<button type="button" class="plat-btn" style="background:${p.color};color:${p.textColor}" data-launch-platform="${p.id}" data-keyword="${esc(item.searchKeyword)}" data-note="${esc(item.orderNote)}">${esc(p.name)}直达</button>`
                ).join('')}
                <button type="button" class="ghost-btn small" data-log-takeout="${item.veggieGrams},${item.proteinGrams},${esc(item.name)}">✅ 记入今日</button>
              </div>
            </div>
          </div>`
        )
        .join('')
    : result.topRecipes
        .map(
          (r) => `
          <div class="agent-rec-card">
            <div class="agent-rec-cover">
              <img src="${esc(r.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(r.title)}" loading="lazy" />
              <div class="recipe-cover-scrim"></div>
              <span class="recipe-cover-badge">🌙 大睡 ${'★'.repeat(r.sleepScore)}</span>
              <span class="recipe-cover-time">⏱️ ${r.cookMinutes}分钟快手</span>
            </div>
            <div class="agent-rec-inner">
              <div class="agent-rec-title">${esc(r.title)}</div>
              <div class="agent-rec-meta">
                <span>🥬 蔬菜 ${r.veggieGrams || 0}g</span>
                <span>🥚 蛋白 ${r.proteinGrams || 0}g</span>
                <span>🔥 约 ${r.calories || 360} kcal</span>
              </div>
              <p class="muted-sm">${esc(r.sleepTip)}</p>
              <div class="platform-btns">
                <button type="button" class="primary-btn small" data-open-recipe="${esc(r.id)}">看做法 / 烹饪</button>
                <button type="button" class="ghost-btn small" data-assign-today-dinner="${esc(r.id)}">排进今晚晚餐</button>
              </div>
            </div>
          </div>`
        )
        .join('');

  $('#agent-result').innerHTML = `
    <div class="agent-diagnosis">
      <strong>🤖 Agent 诊断：</strong>${esc(result.diagnosis)}
    </div>
    <div class="agent-rec-grid">${cardsHtml}</div>
    <div class="agent-avoid-bar">
      <span>🚫 今晚大睡避雷：</span>
      ${result.avoidList.map((a) => `<span class="avoid-tag">${esc(a)}</span>`).join('')}
    </div>
  `;
}

function renderTodayMeals(stats) {
  const todayKey = getTodayKey();
  const slots = [
    { key: 'lunch', label: '☀️ 今日午餐（可高蛋白蓄能）', recipe: stats.todayLunch },
    { key: 'dinner', label: `🌙 今日晚餐（建议 ${computeCircadianPlan(state.settings.bedtime, state.settings.dinnerGapHours).milestones[2].time} 前吃完）`, recipe: stats.todayDinner },
  ];

  $('#today-meals-grid').innerHTML = slots
    .map((s) =>
      s.recipe
        ? `
        <div class="meal-slot-card">
          <img class="meal-slot-thumb" src="${esc(s.recipe.image || '/assets/dish-tomato-tofu.jpg')}" alt="${esc(s.recipe.title)}" />
          <div class="meal-slot-info">
            <div class="slot-label">${esc(s.label)}</div>
            <div class="slot-recipe-title">${esc(s.recipe.title)}</div>
            <div class="recipe-metrics">
              <span>⏱️ ${s.recipe.cookMinutes}分钟</span>
              <span>🥬 ${s.recipe.veggieGrams || 0}g</span>
              <span>🥚 ${s.recipe.proteinGrams || 0}g</span>
            </div>
            <div class="btn-row">
              <button class="primary-btn small" data-open-recipe="${esc(s.recipe.id)}">做菜/详情</button>
              <button class="ghost-btn small" data-pick-slot="${todayKey}|${s.key}">换一道</button>
            </div>
          </div>
        </div>`
        : `
        <div class="meal-slot-card">
          <div class="meal-slot-info">
            <div class="slot-label">${esc(s.label)}</div>
            <div class="slot-empty">还没安排，别等饿了再纠结～</div>
            <div class="btn-row">
              <button class="ghost-btn small" data-pick-slot="${todayKey}|${s.key}">＋ 从菜谱库选一道</button>
            </div>
          </div>
        </div>`
    )
    .join('');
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
      <div class="card" style="grid-column: 1 / -1; text-align:center; padding: 36px;">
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

  $('#grocery-summary').textContent = `本周共需采购 ${data.totalToBuy} 项（已购 ${data.checkedCount} 项），已自动隐藏 ${data.pantryItems.length} 项家里常备调料。`;
  $('#pantry-hit-count').textContent = String(data.pantryItems.length);

  // Instant grocery delivery links using first few unbought items
  const topUnbought = data.buyItems
    .filter((i) => !i.checked)
    .slice(0, 3)
    .map((i) => i.name)
    .join(' ');
  const query = topUnbought || '生鲜蔬菜 鸡蛋 鸡胸肉';

  $('#grocery-platform-links').innerHTML = GROCERY_PLATFORMS.map(
    (p) =>
      `<a class="plat-btn" style="background:${p.color};color:#fff" href="${p.webUrl(query)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}搜缺口菜 ↗</a>`
  ).join('');

  if (!data.grouped.length) {
    $('#grocery-groups').innerHTML = `
      <div class="card" style="grid-column: 1/-1; text-align:center;">
        <p class="muted-sm">本周排菜还是空的！去「一周排菜」点一下“一键排大睡轻晚周”，这里会自动合并所有待买食材。</p>
      </div>`;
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
                ${
                  item.custom
                    ? `<button type="button" class="text-btn muted" data-del-custom="${esc(item.id)}" title="删除">✕</button>`
                    : ''
                }
              </label>`
            )
            .join('')}
        </div>`
      )
      .join('');
  }

  $('#pantry-hit-list').innerHTML = data.pantryItems.length
    ? data.pantryItems
        .map((i) => `<span class="tag-pill">${esc(i.name)} (${esc(formatAmount(i.amount, i.unit))})</span>`)
        .join('')
    : '<span class="muted-sm">本周排菜暂未命中家里常备项。</span>';

  $('#pantry-tags').innerHTML = state.pantry
    .map(
      (p) =>
        `<span class="pantry-tag">${esc(p)} <button type="button" data-del-pantry="${esc(p)}" aria-label="移除">✕</button></span>`
    )
    .join('');

  updateNavBadges();
}

function renderStudio() {
  // Populate settings inputs
  $('#ai-base-url').value = state.settings.ai?.baseUrl || '';
  $('#ai-model').value = state.settings.ai?.model || 'deepseek-chat';
  $('#ai-api-key').value = state.settings.ai?.apiKey || '';
  $('#ai-use-proxy').checked = state.settings.ai?.useProxy !== false;

  $('#goal-nickname').value = state.settings.nickname || '大睡理论践行者';
  $('#goal-gap').value = state.settings.dinnerGapHours || 3;
  $('#goal-water').value = state.settings.waterGoalMl || 2000;
  $('#goal-veggie').value = state.settings.veggieGoalG || 400;
  $('#goal-protein').value = state.settings.proteinGoalG || 70;

  // Populate poster recipe select
  const sel = $('#poster-recipe-select');
  sel.innerHTML = state.recipes
    .map((r) => `<option value="${esc(r.id)}">${r.emoji || '🍲'} ${esc(r.title)}</option>`)
    .join('');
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
      <span class="detail-pill">🥬 蔬菜约 ${Math.round((recipe.veggieGrams || 0) * ratio)}g</span>
      <span class="detail-pill">🥚 蛋白约 ${Math.round((recipe.proteinGrams || 0) * ratio)}g</span>
      <span class="detail-pill">🔥 约 ${Math.round((recipe.calories || 360) * ratio)} kcal</span>
    </div>

    <div class="detail-sleep-box">
      <strong>🌙 大睡食堂体检：</strong>${esc(recipe.sleepTip || '清淡易消化，适合晚饭。')}
    </div>

    <div class="serving-bar">
      <strong>准备食材（自动按人数换算）</strong>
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
      <strong>✨ AI 一键魔改此菜谱（生成新版本存进菜谱库）</strong>
      <div class="rewrite-grid">
        ${REWRITE_MODES.map(
          (m) => `
          <button type="button" class="rewrite-btn" data-rewrite-mode="${m.id}">
            <strong>${esc(m.label)}</strong>
            <span>${esc(m.desc)}</span>
          </button>`
        ).join('')}
      </div>
    </div>

    <div class="btn-row" style="justify-content: space-between;">
      <div class="btn-row">
        <button class="primary-btn" id="btn-start-cook">🍳 开始沉浸做菜</button>
        <button class="ghost-btn small" id="btn-detail-poster">🎨 生成一图流菜谱卡</button>
        <button class="ghost-btn small" id="btn-detail-to-dinner">📅 排进今晚晚餐</button>
      </div>
      <button class="danger-btn small" id="btn-delete-recipe">删除菜谱</button>
    </div>
  `;
}

// Cook Mode with auto duration timer detection & WakeLock
async function startCookMode(recipe) {
  cookRecipe = recipe;
  cookStepIndex = 0;
  $('#modal-recipe').classList.add('hidden');
  $('#cook-overlay').classList.remove('hidden');
  $('#cook-title').textContent = `${recipe.emoji || '🍲'} ${recipe.title}`;
  renderCookStep();

  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {
    // Wake lock optional
  }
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

  // Detect durations like "8 分钟", "30秒"
  const matches = [...stepText.matchAll(/(\d+)\s*(分钟|分|秒)/g)];
  const timersEl = $('#cook-timers');
  if (!matches.length) {
    timersEl.innerHTML = '';
    return;
  }
  timersEl.innerHTML = matches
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
          <div class="muted-sm" style="margin:0;">${r.cookMinutes}分钟 · 大睡 ${'★'.repeat(r.sleepScore)} · 🥬${r.veggieGrams || 0}g · 🥚${r.proteinGrams || 0}g</div>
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
    const lunch = poolLunch[i % poolLunch.length];
    const dinner = poolDinner[(i + 2) % poolDinner.length];
    state.mealPlan[day.key] = {
      lunch: lunch?.id || '',
      dinner: dinner?.id || '',
    };
  });
  saveState(state);
  renderWeekPlan();
  updateNavBadges();
  showToast(style === 'muscle' ? '💪 已按薄肌高蛋白排满未来 7 天！' : '🌙 已按大睡轻晚餐排满未来 7 天，买菜清单已自动合并！');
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
  submitBtn.textContent = '⏳ 正在结构化解析...';

  try {
    let result;
    if (importMode === 'fridge') {
      result = await generateFridgeRecipe({
        fridgeItems: $('#import-fridge-input').value,
        aiSettings: state.settings.ai,
      });
    } else if (importMode === 'image') {
      result = await parseRecipeInput({
        text: '',
        imageDataUrl: importImageDataUrl,
        aiSettings: state.settings.ai,
      });
    } else {
      result = await parseRecipeInput({
        text: $('#import-text-input').value,
        aiSettings: state.settings.ai,
      });
    }

    state.recipes.unshift(result.recipe);
    saveState(state);
    $('#modal-import').classList.add('hidden');
    $('#import-text-input').value = '';
    $('#import-fridge-input').value = '';
    updateNavBadges();
    renderRecipes();
    openRecipeDetail(result.recipe.id);
    showToast(
      result.mode === 'llm'
        ? `✨ AI 已提取「${result.recipe.title}」并存入菜谱库！`
        : `⚡ 本地引擎已秒解析「${result.recipe.title}」（大睡友好度 ${result.recipe.sleepScore}★）`
    );
  } catch (err) {
    errEl.textContent = err.message || '解析失败，请检查输入';
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '✨ 立即结构化整理';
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

// Event Wiring
function bindEvents() {
  // Navigation
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-tab]');
    if (navBtn) {
      switchTab(navBtn.dataset.tab);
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

    // Add water / veggie / protein
    const waterBtn = e.target.closest('[data-add-water]');
    if (waterBtn) {
      const add = Number(waterBtn.dataset.addWater);
      const log = ensureTodayLog(state);
      log.waterMl = (log.waterMl || 0) + add;
      saveState(state);
      renderToday();
      const left = Math.max(0, (state.settings.waterGoalMl || 2000) - log.waterMl);
      showToast(left === 0 ? '💧 强者喝大水！今日 2L 大水目标已达成！' : `💧 +${add}ml！距离今日大水目标还差 ${left}ml`);
      return;
    }

    const vegBtn = e.target.closest('[data-add-veggie]');
    if (vegBtn) {
      const add = Number(vegBtn.dataset.addVeggie);
      const log = ensureTodayLog(state);
      log.extraVeggieG = (log.extraVeggieG || 0) + add;
      saveState(state);
      renderToday();
      showToast(`🥬 +${add}g 大菜！肠道与精力值拉满`);
      return;
    }

    const proBtn = e.target.closest('[data-add-protein]');
    if (proBtn) {
      const add = Number(proBtn.dataset.addProtein);
      const log = ensureTodayLog(state);
      log.extraProteinG = (log.extraProteinG || 0) + add;
      saveState(state);
      renderToday();
      showToast(`🥚 +${add}g 优质蛋白，薄肌理论稳了！`);
      return;
    }

    // Agent mode chip
    const agentModeBtn = e.target.closest('[data-agent-mode]');
    if (agentModeBtn) {
      agentMode = agentModeBtn.dataset.agentMode;
      $$('[data-agent-mode]').forEach((b) => b.classList.toggle('active', b === agentModeBtn));
      renderAgentRecommendation();
      return;
    }

    // Native Accessibility One-Click Auto-Order to Checkout!
    const autoOrderBtn = e.target.closest('[data-auto-order]');
    if (autoOrderBtn) {
      hapticTap('Heavy');
      const platform = $('#auto-order-platform')?.value || 'meituan';
      const keyword = autoOrderBtn.dataset.keyword || '';
      const dishName = autoOrderBtn.dataset.dish || keyword;
      const orderNote = autoOrderBtn.dataset.note || '少油少盐免辣';
      const budget = Number($('#agent-budget-input')?.value) || 35;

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
          showToast('🔐 请先开启「大睡食堂 · 自动点外卖 Agent」无障碍开关（3秒搞定）');
          openTakeoutAccessibilitySettings();
        } else {
          showToast(res?.message || '已触发自动点单');
        }
      });
      return;
    }

    // Launch delivery platform
    const launchBtn = e.target.closest('[data-launch-platform]');
    if (launchBtn) {
      hapticTap('Medium');
      const plat = DELIVERY_PLATFORMS.find((p) => p.id === launchBtn.dataset.launchPlatform);
      const kw = launchBtn.dataset.keyword || '';
      const note = launchBtn.dataset.note || '';
      if (navigator.clipboard) {
        navigator.clipboard.writeText(`${kw}\n${note}`).catch(() => {});
      }
      if (plat) {
        openExternalDeliveryApp(plat, kw);
        showToast(`🛵 已复制关键词和防坑备注，正在唤起${plat.name}...`);
      }
      return;
    }

    // Log chosen takeout into today stats
    const logTakeoutBtn = e.target.closest('[data-log-takeout]');
    if (logTakeoutBtn) {
      const [veg, pro, name] = logTakeoutBtn.dataset.logTakeout.split(',');
      const log = ensureTodayLog(state);
      log.extraVeggieG = (log.extraVeggieG || 0) + Number(veg || 0);
      log.extraProteinG = (log.extraProteinG || 0) + Number(pro || 0);
      saveState(state);
      renderToday();
      showToast(`✅ 已记入今日外卖「${name}」（+${veg}g 蔬菜 / +${pro}g 蛋白）`);
      return;
    }

    // Assign today dinner
    const assignDinnerBtn = e.target.closest('[data-assign-today-dinner]');
    if (assignDinnerBtn) {
      const todayKey = getTodayKey();
      state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: assignDinnerBtn.dataset.assignTodayDinner };
      saveState(state);
      renderToday();
      showToast('🌙 已排进今晚晚餐，买菜清单已同步更新！');
      return;
    }

    // Open recipe detail
    const openRec = e.target.closest('[data-open-recipe]');
    if (openRec) {
      openRecipeDetail(openRec.dataset.openRecipe);
      return;
    }

    // Recipe tag filter
    const filterChip = e.target.closest('[data-tag]');
    if (filterChip) {
      activeTag = filterChip.dataset.tag;
      $$('[data-tag]').forEach((b) => b.classList.toggle('active', b === filterChip));
      renderRecipes();
      return;
    }

    // Pick slot for plan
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
      showToast('✅ 排菜已更新，买菜清单已自动合并');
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

    // Delete custom grocery
    const delCustom = e.target.closest('[data-del-custom]');
    if (delCustom) {
      e.preventDefault();
      state.customGrocery = state.customGrocery.filter((c) => c.id !== delCustom.dataset.delCustom);
      saveState(state);
      renderGrocery();
      return;
    }

    // Delete pantry item
    const delPantry = e.target.closest('[data-del-pantry]');
    if (delPantry) {
      state.pantry = state.pantry.filter((p) => p !== delPantry.dataset.delPantry);
      saveState(state);
      renderGrocery();
      return;
    }

    // Import subtabs
    const impTab = e.target.closest('[data-import-mode]');
    if (impTab) {
      importMode = impTab.dataset.importMode;
      $$('[data-import-mode]').forEach((b) => b.classList.toggle('active', b === impTab));
      $$('.import-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `import-pane-${importMode}`));
      return;
    }

    // Sample import texts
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

    // Poster type switch
    const posterTypeBtn = e.target.closest('[data-poster-type]');
    if (posterTypeBtn) {
      posterType = posterTypeBtn.dataset.posterType;
      renderStudio();
      return;
    }

    // Recipe detail actions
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
      showToast('🌙 已设为今晚晚餐！');
      return;
    }
    if (e.target.id === 'btn-delete-recipe') {
      if (state.recipes.length <= 1) {
        showToast('至少保留一道菜谱吧～');
        return;
      }
      state.recipes = state.recipes.filter((x) => x.id !== activeDetailRecipeId);
      saveState(state);
      $('#modal-recipe').classList.add('hidden');
      renderRecipes();
      updateNavBadges();
      showToast('已删除该菜谱');
      return;
    }

    // AI Rewrite button
    const rewriteBtn = e.target.closest('[data-rewrite-mode]');
    if (rewriteBtn) {
      const recipe = state.recipes.find((x) => x.id === activeDetailRecipeId);
      if (!recipe) return;
      const modeId = rewriteBtn.dataset.rewriteMode;
      rewriteBtn.disabled = true;
      showToast('✨ 正在按目标改写菜谱...');
      rewriteRecipe({ recipe, modeId, aiSettings: state.settings.ai })
        .then((res) => {
          state.recipes.unshift(res.recipe);
          saveState(state);
          activeDetailRecipeId = res.recipe.id;
          activeDetailServings = res.recipe.servings || 2;
          renderRecipeDetailModal();
          renderRecipes();
          updateNavBadges();
          showToast(`🎉 已生成「${res.recipe.title}」并存入菜谱库！`);
        })
        .catch((err) => showToast(`改写失败：${err.message}`))
        .finally(() => {
          rewriteBtn.disabled = false;
        });
      return;
    }

    // Cook mode timer click
    const timerBtn = e.target.closest('[data-timer-secs]');
    if (timerBtn && !timerBtn.classList.contains('running')) {
      let left = Number(timerBtn.dataset.timerSecs);
      timerBtn.classList.add('running');
      const updateLabel = () => {
        const mm = String(Math.floor(left / 60)).padStart(2, '0');
        const ss = String(left % 60).padStart(2, '0');
        timerBtn.textContent = `⏱️ 剩余 ${mm}:${ss}`;
      };
      updateLabel();
      const iv = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(iv);
          timerBtn.classList.remove('running');
          timerBtn.textContent = '🔔 时间到！';
          showToast('🔔 烹饪计时到啦！');
        } else {
          updateLabel();
        }
      }, 1000);
      cookTimerIntervals.push(iv);
    }
  });

  // Checkboxes in Grocery & Recipe Cover Photo Upload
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
          renderToday();
          showToast('📸 已更新你的成品实拍图！');
        }
      };
      reader.readAsDataURL(file);
    }
  });

  // Direct ID bindings
  $('#btn-theme-toggle').addEventListener('click', toggleTheme);
  $('#btn-theme-toggle-mobile').addEventListener('click', toggleTheme);
  $('#btn-quick-import').addEventListener('click', () => openImportModal('text'));
  $('#btn-quick-import-mobile').addEventListener('click', () => openImportModal('text'));
  $('#btn-open-import-main').addEventListener('click', () => openImportModal('text'));
  $('#btn-submit-import').addEventListener('click', handleSubmitImport);

  $('#bedtime-input').addEventListener('change', (e) => {
    state.settings.bedtime = e.target.value || '23:00';
    saveState(state);
    renderToday();
    showToast(`🌙 已更新大睡时间为 ${state.settings.bedtime}，晚餐红线已重算`);
  });

  $('#btn-enable-reminders').addEventListener('click', async () => {
    hapticTap('Medium');
    const res = await scheduleDailyBigSleepReminders(state.settings.bedtime, state.settings.dinnerGapHours);
    showToast(res.message);
  });

  $('#btn-checkin-dinner').addEventListener('click', () => {
    hapticTap('Medium');
    const log = ensureTodayLog(state);
    log.dinnerDone = !log.dinnerDone;
    log.dinnerDoneAt = log.dinnerDone ? new Date().toISOString() : null;
    saveState(state);
    renderToday();
    showToast(log.dinnerDone ? '🥢 漂亮！晚饭提前封筷，胃今天准时下班！' : '已取消封筷打卡');
  });

  $('#btn-checkin-sleep').addEventListener('click', () => {
    const log = ensureTodayLog(state);
    log.sleepReady = !log.sleepReady;
    log.sleepReadyAt = log.sleepReady ? new Date().toISOString() : null;
    saveState(state);
    renderToday();
    showToast(log.sleepReady ? '💤 晚安！把明天的卷留给 AI，你安心睡大觉！' : '已取消大睡打卡');
  });

  $('#agent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    renderAgentRecommendation();
    showToast('🤖 Agent 已根据大睡红线与营养缺口更新方案');
  });

  $('#btn-go-plan-today').addEventListener('click', () => switchTab('plan'));
  $('#btn-open-daily-poster').addEventListener('click', () => {
    posterType = 'daily';
    switchTab('studio');
  });

  $('#btn-auto-pick-today').addEventListener('click', () => {
    const candidates = state.recipes.filter((r) => (r.sleepScore || 4) >= 4);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] || state.recipes[0];
    if (!pick) return;
    const todayKey = getTodayKey();
    state.mealPlan[todayKey] = { ...(state.mealPlan[todayKey] || {}), dinner: pick.id };
    saveState(state);
    renderToday();
    showToast(`🎲 今晚就吃「${pick.title}」，大睡友好 ${pick.sleepScore}★！`);
  });

  $('#recipe-search').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderRecipes();
  });

  $('#btn-auto-week-sleep').addEventListener('click', () => autoFillWeek('sleep'));
  $('#btn-auto-week-muscle').addEventListener('click', () => autoFillWeek('muscle'));
  $('#btn-clear-week').addEventListener('click', () => {
    state.mealPlan = {};
    saveState(state);
    renderWeekPlan();
    updateNavBadges();
    showToast('已清空本周排菜');
  });

  $('#custom-grocery-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#custom-grocery-name').value.trim();
    const qtyRaw = $('#custom-grocery-qty').value.trim();
    if (!name) return;
    const m = qtyRaw.match(/^([0-9.]+)\s*(.*)$/);
    state.customGrocery.push({
      id: `c-${Date.now()}`,
      name,
      amount: m ? Number(m[1]) : null,
      unit: m ? m[2] : qtyRaw,
    });
    saveState(state);
    $('#custom-grocery-name').value = '';
    $('#custom-grocery-qty').value = '';
    renderGrocery();
    showToast(`＋ 已将「${name}」加入买菜清单`);
  });

  $('#btn-copy-grocery').addEventListener('click', () => {
    const weekKeys = getWeekDates().map((d) => d.key);
    const text = formatGroceryForWeChat(buildGroceryList(state, weekKeys));
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        () => showToast('📋 已复制买菜清单，直接去微信粘贴给家人/对象！'),
        () => showToast('复制受限，请手动选择')
      );
    }
  });

  $('#btn-clear-checked').addEventListener('click', () => {
    state.groceryChecked = {};
    saveState(state);
    renderGrocery();
    showToast('已重置清单勾选状态');
  });

  $('#btn-pantry-add').addEventListener('click', () => {
    const raw = $('#pantry-add-input').value.trim();
    if (!raw) return;
    raw
      .split(/[,，、\s]+/)
      .map(normalizeIngredientName)
      .filter(Boolean)
      .forEach((item) => {
        if (!state.pantry.includes(item)) state.pantry.push(item);
      });
    $('#pantry-add-input').value = '';
    saveState(state);
    renderGrocery();
    showToast('🧂 已更新家里常备调料库');
  });

  // Image upload preview
  $('#import-image-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importImageDataUrl = reader.result;
      const img = $('#import-image-preview');
      img.src = importImageDataUrl;
      img.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  // Studio controls
  $('#poster-recipe-select').addEventListener('change', (e) => {
    posterRecipeId = e.target.value;
    drawPoster();
  });

  $('#btn-download-poster').addEventListener('click', async () => {
    hapticTap('Medium');
    const canvas = $('#poster-canvas');
    const filename =
      posterType === 'daily'
        ? `大睡理论践行日报-${getTodayKey()}.png`
        : `大睡食堂菜谱卡-${posterRecipeId}.png`;
    const mode = await sharePosterCanvas(canvas, filename);
    showToast(mode === 'download' ? '🎨 高清 1080×1440 海报已保存，去小红书/朋友圈晒图吧！' : '🎨 已唤起系统分享面板！');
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
    showToast('✅ 模型接口配置已保存（仅存本机浏览器）');
  });

  $('#btn-fill-deepseek').addEventListener('click', () => {
    $('#ai-base-url').value = 'https://api.deepseek.com/v1';
    $('#ai-model').value = 'deepseek-chat';
    showToast('已填入 DeepSeek 模板，补上你的 API Key 并保存即可');
  });

  $('#btn-fill-ollama').addEventListener('click', () => {
    $('#ai-base-url').value = 'http://127.0.0.1:11434/v1';
    $('#ai-model').value = 'qwen2.5:7b';
    $('#ai-api-key').value = 'ollama';
    showToast('已填入本地 Ollama 模板，零费用完全离线运行');
  });

  $('#goals-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.nickname = $('#goal-nickname').value.trim() || '大睡理论践行者';
    state.settings.dinnerGapHours = Math.max(2, Math.min(5, Number($('#goal-gap').value) || 3));
    state.settings.waterGoalMl = Math.max(1000, Number($('#goal-water').value) || 2000);
    state.settings.veggieGoalG = Math.max(150, Number($('#goal-veggie').value) || 400);
    state.settings.proteinGoalG = Math.max(30, Number($('#goal-protein').value) || 70);
    saveState(state);
    drawPoster();
    showToast('✅ 个人大理论目标已更新');
  });

  $('#btn-export-md').addEventListener('click', () => {
    downloadTextFile(`大睡食堂菜谱库-${getTodayKey()}.md`, exportRecipesAsMarkdown(state.recipes), 'text/markdown;charset=utf-8');
    showToast('📝 已导出 Markdown 菜谱库，随时可迁移到 Obsidian/Notion！');
  });

  $('#btn-export-json').addEventListener('click', () => {
    const cleanBackup = structuredClone(state);
    if (cleanBackup.settings?.ai) cleanBackup.settings.ai.apiKey = '';
    downloadTextFile(`dashui-kitchen-backup-${getTodayKey()}.json`, JSON.stringify(cleanBackup, null, 2), 'application/json');
    showToast('💾 已导出完整 JSON 备份（已自动剥离 API Key 保安全）');
  });

  $('#input-import-json').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.recipes)) throw new Error('无效备份文件');
        const keepKey = state.settings.ai?.apiKey || '';
        state = { ...state, ...parsed };
        if (keepKey && state.settings?.ai && !state.settings.ai.apiKey) {
          state.settings.ai.apiKey = keepKey;
        }
        saveState(state);
        renderToday();
        renderStudio();
        showToast('📂 备份导入成功！');
      } catch (err) {
        showToast(`导入失败：${err.message}`);
      }
    };
    reader.readAsText(file);
  });

  $('#btn-copy-agent-curl').addEventListener('click', () => {
    const cmd = `curl -X POST ${location.origin}/api/agent/decide -H "Content-Type: application/json" -d '{"bedtime":"23:00","mode":"takeout","budget":35,"note":"加班太累想喝热汤补蛋白"}'`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(cmd).then(() => showToast('🤖 已复制 Agent REST API 调用命令，可直接接入快捷指令/MCP！'));
    }
  });

  $('#btn-reset-demo').addEventListener('click', () => {
    state = resetToDefaultState();
    applyTheme();
    renderToday();
    renderStudio();
    showToast('已重置为初始示例数据');
  });

  $('#btn-grant-a11y').addEventListener('click', async () => {
    hapticTap('Medium');
    const opened = await openTakeoutAccessibilitySettings();
    if (!opened) {
      showToast('请在 Android 原生 App 内点击开启无障碍自动点单授权');
    } else {
      showToast('👉 请在「已下载的应用」里打开「大睡食堂 · 自动点外卖 Agent」');
    }
  });

  // Cook mode controls
  $('#btn-exit-cook').addEventListener('click', stopCookMode);
  $('#btn-cook-prev').addEventListener('click', () => {
    if (cookStepIndex > 0) {
      cookStepIndex--;
      renderCookStep();
    }
  });
  $('#btn-cook-next').addEventListener('click', () => {
    if (!cookRecipe) return;
    if (cookStepIndex < cookRecipe.steps.length - 1) {
      cookStepIndex++;
      renderCookStep();
    } else {
      stopCookMode();
      showToast('🎉 美味出锅！记得按时吃完早点睡大觉！');
    }
  });
  $('#btn-cook-speak').addEventListener('click', () => {
    if (!cookRecipe || !('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音朗读');
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(cookRecipe.steps[cookStepIndex] || '');
    u.lang = 'zh-CN';
    window.speechSynthesis.speak(u);
  });
}

async function refreshTakeoutAgentBar() {
  const status = await getTakeoutAgentStatus();
  const dot = $('#auto-order-dot');
  const txt = $('#auto-order-status-text');
  const btn = $('#btn-grant-a11y');
  if (!dot || !txt || !btn) return;

  if (status.webOnly) {
    dot.classList.remove('ready');
    txt.textContent = '原生自动点外卖（装 Android App 后支持自动搜店加购到付款页）';
    btn.classList.add('hidden');
    return;
  }

  if (status.accessibilityEnabled) {
    dot.classList.add('ready');
    const plats = (status.installedPlatforms || []).length;
    const llmTag = state.settings.ai?.apiKey ? ' · AI 看屏规划已激活' : ' · 零Key极速引擎';
    txt.textContent = `自动点外卖 Agent 就绪（检测到 ${plats} 个外卖平台${llmTag}，付款前自动停手）`;
    btn.textContent = '无障碍设置';
  } else {
    dot.classList.remove('ready');
    txt.textContent = '开启无障碍权限后，可一键自动搜店加购并填「少油少盐」备注到付款页';
    btn.textContent = '去开启（3秒）';
    btn.classList.remove('hidden');
  }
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

// Refresh countdown every 30s
setInterval(() => {
  if (activeTab === 'today') renderToday();
}, 30000);

// Register PWA Service Worker (browser only; Capacitor serves native bundled assets directly)
if (!isNativeApp() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
