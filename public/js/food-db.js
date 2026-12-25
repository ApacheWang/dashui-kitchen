// Local loader & lookup engine for:
// 1. China Food Composition Table 6th Ed. (1,661 Chinese foods, /data/cn-food-db.json)
// 2. HowToCook Open Chinese Recipe Catalog (313 structured recipes, /data/howtocook-catalog.json)

let cnFoodPromise = null;
let howToCookPromise = null;

export function loadCnFoodDb() {
  if (!cnFoodPromise) {
    cnFoodPromise = fetch('/data/cn-food-db.json')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return cnFoodPromise;
}

export function loadHowToCookCatalog() {
  if (!howToCookPromise) {
    howToCookPromise = fetch('/data/howtocook-catalog.json')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return howToCookPromise;
}

const FOOD_ALIASES = {
  番茄: '西红柿',
  米饭: '稻米(蒸饭)',
  白米饭: '稻米(蒸饭)',
  鸡胸肉: '鸡胸脯肉',
  鸡胸: '鸡胸脯肉',
  青菜: '小白菜',
  生菜: '莴苣',
  花菜: '菜花',
  土豆: '马铃薯',
  红薯: '甘薯',
  鸡蛋: '鸡蛋(白皮)',
  水煮蛋: '鸡蛋(煮)',
  煎蛋: '鸡蛋(炒)',
  嫩豆腐: '豆腐(南)',
  老豆腐: '豆腐(北)',
  牛奶: '牛乳',
  酸奶: '酸奶',
  大白菜: '白菜',
  娃娃菜: '白菜',
  油麦菜: '油麦菜',
  牛肉: '牛肉(瘦)',
  肥牛: '牛肉(肥瘦)',
  三文鱼: '大马哈鱼',
  鲈鱼: '鲈鱼',
  虾仁: '对虾',
  西兰花: '西兰花',
  菠菜: '菠菜',
  黄瓜: '黄瓜',
  木耳: '木耳(水发)',
  金针菇: '金针菇',
  白萝卜: '萝卜(白)',
  胡萝卜: '胡萝卜(红)',
  小米粥: '小米粥',
};

export function extractGramsFromPortion(portion = '', fallback = 150) {
  const s = String(portion || '');
  const g = s.match(/(\d+(?:\.\d+)?)\s*(?:g|克|ml|毫升)/i);
  if (g) return Math.max(10, Math.min(1500, Number(g[1])));
  const jin = s.match(/(\d+(?:\.\d+)?)\s*两/);
  if (jin) return Math.round(Number(jin[1]) * 50);
  if (/半碗/.test(s)) return 100;
  if (/一碗|1碗/.test(s)) return 180;
  if (/半个|半根/.test(s)) return 80;
  if (/1个|一个|1根|一根/.test(s)) return 120;
  if (/2个|两个/.test(s)) return 140;
  return fallback;
}

export async function lookupChineseFood(rawName, grams = 100) {
  const db = await loadCnFoodDb();
  if (!db.length) return null;

  const clean = String(rawName || '')
    .replace(/（.*?）|\(.*?\)|约|\d+[g克个碗份勺两ml]+/gi, '')
    .replace(/清蒸|白灼|清炒|水煮|凉拌|嫩煎|烤|炒|炖|焖|少油|无糖/g, '')
    .trim();
  if (!clean || clean.length < 1) return null;

  const target = FOOD_ALIASES[clean] || clean;

  // 1. Exact name match
  let match = db.find((f) => f.n === target || f.n === clean);
  // 2. Prefix match (e.g., "鸡胸脯肉" or "西红柿（代表值）")
  if (!match) {
    match = db.find((f) => f.n.startsWith(target) || f.n.startsWith(clean));
  }
  // 3. Substring match (prefer shortest canonical food name)
  if (!match && target.length >= 2) {
    const candidates = db.filter((f) => f.n.includes(target) || (clean.length >= 2 && f.n.includes(clean)));
    if (candidates.length) {
      candidates.sort((a, b) => a.n.length - b.n.length);
      match = candidates[0];
    }
  }
  if (!match) return null;

  const ratio = grams / 100;
  const scale1 = (v) => (v === undefined || v === null ? null : Math.round(v * ratio * 10) / 10);
  const scale0 = (v) => (v === undefined || v === null ? null : Math.round(v * ratio));

  return {
    matchedName: match.n,
    category: match.c,
    grams,
    calories: Math.round(match.k * ratio),
    proteinGrams: scale1(match.p),
    fatGrams: scale1(match.f),
    carbsGrams: scale1(match.cb),
    fiberGrams: scale1(match.fb),
    sodiumMg: scale0(match.na),
    potassiumMg: scale0(match.ka),
    calciumMg: scale0(match.ca),
    magnesiumMg: scale0(match.mg),
    ironMg: scale1(match.fe),
    zincMg: scale1(match.zn),
    vitaminCMg: scale0(match.vc),
    vitaminAMcg: scale0(match.va),
    vitaminBMg: scale1(match.vb),
    isVeggie: /蔬菜|菌藻/.test(match.c || ''),
  };
}
