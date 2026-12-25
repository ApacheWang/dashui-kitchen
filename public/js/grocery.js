import { INGREDIENT_CATEGORIES } from './data.js';

export function normalizeIngredientName(name = '') {
  return String(name)
    .trim()
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/\s+/g, '');
}

export function isPantryItem(name, pantryList = []) {
  const norm = normalizeIngredientName(name);
  return pantryList.some((p) => {
    const pn = normalizeIngredientName(p);
    return norm === pn || norm.includes(pn) || pn.includes(norm);
  });
}

export function inferCategory(name = '') {
  const s = String(name);
  if (/油麦菜|油菜|青菜|生菜|白菜|娃娃菜|菠菜|菜心|西兰花|萝卜|番茄|西红柿|黄瓜|南瓜|芦笋|豆芽|木耳|菇|笋|茄子|土豆|青椒/.test(s)) {
    return 'veggie';
  }
  if (/盐|食用油|橄榄油|花生油|菜籽油|香油|芝麻油|辣油|红油|生抽|老抽|豉油|蚝油|料酒|醋|糖|淀粉|胡椒|花椒|八角|葱|姜|蒜|干辣椒|小米辣|酱|底料|鸡精|鲜|芝麻|孜然/.test(s)) {
    return 'seasoning';
  }
  if (/鱼|虾|鸡|牛|猪|肉|蛋|排骨|肥牛|三文鱼|里脊|培根|蛤|蟹|鸭|羊/.test(s)) {
    return 'protein';
  }
  if (/豆腐|粉丝|米|面|饭|粉条|紫薯|红薯|玉米|燕麦|年糕|饺子|腐竹/.test(s)) {
    return 'staple';
  }
  if (/奶|酸奶|芝士|柠檬|苹果|香蕉|核桃|杏仁|坚果|蓝莓|牛油果/.test(s)) {
    return 'dairy';
  }
  return 'veggie';
}

export function buildGroceryList(state, weekKeys) {
  const recipeMap = new Map(state.recipes.map((r) => [r.id, r]));
  const aggregated = new Map();

  for (const dayKey of weekKeys) {
    const plan = state.mealPlan[dayKey];
    if (!plan) continue;
    for (const slot of ['lunch', 'dinner']) {
      const recipeId = plan[slot];
      if (!recipeId) continue;
      const recipe = recipeMap.get(recipeId);
      if (!recipe) continue;

      for (const ing of recipe.ingredients || []) {
        const cleanName = normalizeIngredientName(ing.name);
        if (!cleanName) continue;
        const unit = (ing.unit || '').trim();
        const key = `${cleanName}__${unit}`;
        const category = ing.category || inferCategory(cleanName);
        const numericAmount = typeof ing.amount === 'number' && !Number.isNaN(ing.amount) ? ing.amount : Number(ing.amount);

        if (!aggregated.has(key)) {
          aggregated.set(key, {
            key,
            name: cleanName,
            amount: Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : null,
            unit,
            category,
            fromRecipes: new Set([recipe.title]),
            isPantry: isPantryItem(cleanName, state.pantry),
            custom: false,
          });
        } else {
          const item = aggregated.get(key);
          if (Number.isFinite(numericAmount) && numericAmount > 0) {
            item.amount = (item.amount || 0) + numericAmount;
          }
          item.fromRecipes.add(recipe.title);
        }
      }
    }
  }

  for (const custom of state.customGrocery || []) {
    const key = `custom__${custom.id}`;
    aggregated.set(key, {
      key,
      id: custom.id,
      name: custom.name,
      amount: custom.amount || null,
      unit: custom.unit || '',
      category: custom.category || inferCategory(custom.name),
      fromRecipes: new Set(['手动添加']),
      isPantry: false,
      custom: true,
    });
  }

  const allItems = [...aggregated.values()].map((item) => ({
    ...item,
    fromRecipes: [...item.fromRecipes],
    checked: Boolean(state.groceryChecked[item.key]),
  }));

  const buyItems = allItems.filter((i) => !i.isPantry);
  const pantryItems = allItems.filter((i) => i.isPantry);

  const grouped = INGREDIENT_CATEGORIES.map((cat) => ({
    ...cat,
    items: buyItems.filter((i) => i.category === cat.id),
  })).filter((g) => g.items.length > 0);

  return {
    grouped,
    buyItems,
    pantryItems,
    totalToBuy: buyItems.length,
    checkedCount: buyItems.filter((i) => i.checked).length,
  };
}

export function formatAmount(amount, unit = '') {
  if (amount == null || amount === '' || Number.isNaN(Number(amount))) {
    return unit || '适量';
  }
  const num = Number(amount);
  const rounded = Number.isInteger(num) ? String(num) : String(Math.round(num * 10) / 10);
  return `${rounded}${unit}`;
}

export function formatGroceryForWeChat(groceryData) {
  const lines = [
    '🛒 本周买菜清单（来自大睡食堂）',
    `共 ${groceryData.totalToBuy} 项（已自动剔除 ${groceryData.pantryItems.length} 项家里常备调料）`,
    '',
  ];
  for (const group of groceryData.grouped) {
    lines.push(`${group.emoji} 【${group.label}】`);
    for (const item of group.items) {
      const mark = item.checked ? '✅' : '▫️';
      lines.push(`${mark} ${item.name}  ${formatAmount(item.amount, item.unit)}`);
    }
    lines.push('');
  }
  lines.push('— 吃完早点睡大觉，把更好的身体留给更强的模型 🌙');
  return lines.join('\n');
}
