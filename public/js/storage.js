import { INITIAL_RECIPES, DEFAULT_PANTRY } from './data.js';

const STORAGE_KEY = 'dashui_kitchen_state_v1';

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekDates(baseDate = new Date()) {
  const list = [];
  const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(baseDate);
    dt.setDate(baseDate.getDate() + i);
    list.push({
      key: getTodayKey(dt),
      label: i === 0 ? '今天' : i === 1 ? '明天' : weekdayNames[dt.getDay()],
      shortDate: `${dt.getMonth() + 1}/${dt.getDate()}`,
      weekday: weekdayNames[dt.getDay()],
    });
  }
  return list;
}

function createDefaultState() {
  const week = getWeekDates();
  const today = week[0].key;
  return {
    version: 1,
    settings: {
      bedtime: '23:00',
      dinnerGapHours: 3,
      calorieGoalKcal: 1800,
      waterGoalMl: 2000,
      veggieGoalG: 400,
      proteinGoalG: 70,
      carbsGoalG: 200,
      fatGoalG: 55,
      theme: 'auto', // 'light' | 'dark' | 'auto'
      accent: 'mistblue', // 'mistblue' | 'terracotta' | 'teal' | 'sage' | 'amber' | 'graphite'
      nickname: '大睡理论践行者',
      ai: {
        baseUrl: '',
        model: 'deepseek-chat',
        apiKey: '',
        useProxy: true,
      },
    },
    recipes: structuredClone(INITIAL_RECIPES),
    pantry: [...DEFAULT_PANTRY],
    mealPlan: {
      [week[0].key]: { lunch: 'r-chicken-broccoli', dinner: 'r-tomato-tofu-egg' },
      [week[1].key]: { lunch: 'r-beef-radish', dinner: 'r-steamed-bass' },
      [week[2].key]: { lunch: 'r-beef-radish', dinner: 'r-shrimp-cabbage' },
      [week[3].key]: { lunch: 'r-egg-lettuce-wrap', dinner: 'r-airfryer-salmon' },
    },
    groceryChecked: {},
    customGrocery: [],
    dailyLogs: {
      [today]: {
        waterMl: 750,
        extraVeggieG: 0,
        extraProteinG: 0,
        meals: [],
        walkMeters: 0,
        walkMinutes: 0,
        walkKcal: 0,
        walks: [],
        dinnerDone: false,
        dinnerDoneAt: null,
        sleepReady: false,
        sleepReadyAt: null,
      },
    },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultState();
      saveState(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw);
    const defaults = createDefaultState();
    const defaultImageById = new Map(INITIAL_RECIPES.map((r) => [r.id, r.image]));
    const recipes = (Array.isArray(parsed.recipes) && parsed.recipes.length ? parsed.recipes : defaults.recipes).map((r) => ({
      ...r,
      image: r.image || defaultImageById.get(r.id) || '/assets/dish-tomato-tofu.jpg',
    }));

    const merged = {
      ...defaults,
      ...parsed,
      settings: {
        ...defaults.settings,
        ...(parsed.settings || {}),
        ai: {
          ...defaults.settings.ai,
          ...(parsed.settings?.ai || {}),
        },
      },
      recipes,
      pantry: Array.isArray(parsed.pantry) ? parsed.pantry : defaults.pantry,
      mealPlan: parsed.mealPlan && typeof parsed.mealPlan === 'object' ? parsed.mealPlan : defaults.mealPlan,
      groceryChecked: parsed.groceryChecked || {},
      customGrocery: Array.isArray(parsed.customGrocery) ? parsed.customGrocery : [],
      dailyLogs: parsed.dailyLogs || {},
    };
    ensureTodayLog(merged);
    return merged;
  } catch {
    return createDefaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Failed to persist state:', err);
  }
}

export function ensureTodayLog(state) {
  const today = getTodayKey();
  if (!state.dailyLogs[today]) {
    state.dailyLogs[today] = {
      waterMl: 0,
      extraVeggieG: 0,
      extraProteinG: 0,
      meals: [],
      walkMeters: 0,
      walkMinutes: 0,
      walkKcal: 0,
      walks: [],
      dinnerDone: false,
      dinnerDoneAt: null,
      sleepReady: false,
      sleepReadyAt: null,
    };
  }
  if (!Array.isArray(state.dailyLogs[today].meals)) state.dailyLogs[today].meals = [];
  if (!Array.isArray(state.dailyLogs[today].walks)) state.dailyLogs[today].walks = [];
  return state.dailyLogs[today];
}

export function getRecent7DaysNutrition(state) {
  const days = [];
  const names = ['日', '一', '二', '三', '四', '五', '六'];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i);
    const key = getTodayKey(dt);
    const log = state.dailyLogs[key] || {};
    const meals = Array.isArray(log.meals) ? log.meals : [];
    const calories = meals.reduce((s, m) => s + (Number(m.totalCalories) || 0), 0);
    const protein = meals.reduce((s, m) => s + (Number(m.proteinGrams) || 0), 0) + (log.extraProteinG || 0);
    const carbs = meals.reduce((s, m) => s + (Number(m.carbsGrams) || 0), 0);
    const fat = meals.reduce((s, m) => s + (Number(m.fatGrams) || 0), 0);
    const veggie = meals.reduce((s, m) => s + (Number(m.veggieGrams) || 0), 0) + (log.extraVeggieG || 0);
    days.push({
      key,
      label: i === 0 ? '今天' : `周${names[dt.getDay()]}`,
      calories: Math.round(calories),
      protein: Math.round(protein),
      carbs: Math.round(carbs),
      fat: Math.round(fat),
      veggie: Math.round(veggie),
      waterMl: log.waterMl || 0,
      mealCount: meals.length,
    });
  }
  return days;
}

export function computeSleepStreak(state) {
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 60; i++) {
    const key = getTodayKey(cursor);
    const log = state.dailyLogs[key];
    if (log && (log.sleepReady || log.dinnerDone)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else if (i === 0) {
      // Today not checked in yet, still check yesterday's active streak
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function exportRecipesAsMarkdown(recipes) {
  const lines = [
    '# 大睡食堂 · 我的私有菜谱库',
    '',
    `> 导出时间：${new Date().toLocaleString('zh-CN')} · 共 ${recipes.length} 道菜谱 · 数据 100% 归你所有`,
    '',
  ];
  for (const r of recipes) {
    lines.push(`## ${r.emoji || '🍲'} ${r.title}`);
    if (r.subtitle) lines.push(`*${r.subtitle}*`);
    lines.push('');
    lines.push(
      `- 份量：${r.servings}人份 | 耗时：${r.cookMinutes}分钟 | 大睡友好度：${'★'.repeat(r.sleepScore)}${'☆'.repeat(5 - r.sleepScore)}`
    );
    lines.push(`- 蔬菜：约 ${r.veggieGrams || 0}g | 蛋白质：约 ${r.proteinGrams || 0}g | 热量：约 ${r.calories || 0} kcal`);
    if (r.sleepTip) lines.push(`- 大睡建议：${r.sleepTip}`);
    lines.push('');
    lines.push('### 食材');
    for (const ing of r.ingredients || []) {
      lines.push(`- ${ing.name}：${ing.amount ?? ''}${ing.unit || ''}`);
    }
    lines.push('');
    lines.push('### 步骤');
    (r.steps || []).forEach((s, idx) => lines.push(`${idx + 1}. ${s}`));
    lines.push('');
    lines.push('---');
    lines.push('');
  }
  return lines.join('\n');
}

export function resetToDefaultState() {
  const fresh = createDefaultState();
  saveState(fresh);
  return fresh;
}
