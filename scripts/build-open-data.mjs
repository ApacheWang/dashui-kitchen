import fs from 'node:fs';
import path from 'node:path';

const SRC_ROOT = 'C:/Users/bc155/AppData/Local/Temp/opencode/open-food-src';
const OUT_DIR = 'F:/dashui-kitchen/public/data';
fs.mkdirSync(OUT_DIR, { recursive: true });

// --- 1. Parse 《中国食物成分表标准版(第6版)》 CSV (1677 Chinese foods) ---
function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function parseNum(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s === '—' || s === '-' || s === '…' || s === 'N' || s === 'null') return null;
  if (/^Tr$/i.test(s)) return 0.1;
  const cleaned = s.replace(/[（）()*,]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

const csvRaw = fs.readFileSync(path.join(SRC_ROOT, 'food_composition_full.csv'), 'utf8').replace(/^\uFEFF/, '');
const csvLines = csvRaw.split(/\r?\n/).filter(Boolean);
const headers = parseCsvLine(csvLines[0]);
const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));

const foods = [];
for (let i = 1; i < csvLines.length; i++) {
  const cols = parseCsvLine(csvLines[i]);
  const name = (cols[idx.foodName] || '').trim();
  const kcal = parseNum(cols[idx.energyKCal]);
  if (!name || kcal === null) continue;

  const b1 = parseNum(cols[idx.thiamin]);
  const b2 = parseNum(cols[idx.riboflavin]);
  const niacin = parseNum(cols[idx.niacin]);
  const vb = b1 !== null || b2 !== null || niacin !== null
    ? Math.round(((b1 || 0) + (b2 || 0) + (niacin || 0)) * 100) / 100
    : null;

  const entry = { n: name, c: (cols[idx.category] || '').split('-')[0], k: Math.round(kcal) };
  const mapFields = [
    ['p', parseNum(cols[idx.protein])],
    ['f', parseNum(cols[idx.fat])],
    ['cb', parseNum(cols[idx.CHO])],
    ['fb', parseNum(cols[idx.dietaryFiber])],
    ['na', parseNum(cols[idx.Na])],
    ['ka', parseNum(cols[idx.K])],
    ['ca', parseNum(cols[idx.Ca])],
    ['mg', parseNum(cols[idx.Mg])],
    ['fe', parseNum(cols[idx.Fe])],
    ['zn', parseNum(cols[idx.Zn])],
    ['vc', parseNum(cols[idx.vitaminC])],
    ['va', parseNum(cols[idx.vitaminA])],
    ['vb', vb],
  ];
  for (const [k, v] of mapFields) {
    if (v !== null) entry[k] = v;
  }
  foods.push(entry);
}

fs.writeFileSync(path.join(OUT_DIR, 'cn-food-db.json'), JSON.stringify(foods));
const foodKb = Math.round(fs.statSync(path.join(OUT_DIR, 'cn-food-db.json')).size / 1024);

// --- 2. Parse Anduin2017/HowToCook (Unlicense Public Domain Chinese Recipes) ---
const CAT_MAP = {
  vegetable_dish: { label: '素菜', img: '/assets/dish-veggie-pot.jpg', emoji: '🥬', veg: 280, pro: 12 },
  meat_dish: { label: '荤菜', img: '/assets/dish-beef-radish.jpg', emoji: '🥩', veg: 100, pro: 34 },
  aquatic: { label: '水产', img: '/assets/dish-bass.jpg', emoji: '🐟', veg: 80, pro: 38 },
  soup: { label: '汤粥', img: '/assets/dish-congee.jpg', emoji: '🍲', veg: 140, pro: 18 },
  staple: { label: '主食', img: '/assets/dish-chicken-broccoli.jpg', emoji: '🍚', veg: 90, pro: 16 },
  breakfast: { label: '早餐', img: '/assets/dish-tomato-tofu.jpg', emoji: '🍳', veg: 60, pro: 18 },
  'semi-finished': { label: '快手菜', img: '/assets/takeout-steam.jpg', emoji: '⚡', veg: 100, pro: 20 },
};

function pickBetterImage(title, catDef) {
  if (/三文鱼/.test(title)) return '/assets/dish-salmon.jpg';
  if (/虾/.test(title)) return '/assets/dish-shrimp.jpg';
  if (/番茄|西红柿|蛋/.test(title)) return '/assets/dish-tomato-tofu.jpg';
  if (/鸡|西兰花/.test(title)) return '/assets/dish-chicken-broccoli.jpg';
  if (/鱼|鲈鱼|鳕鱼/.test(title)) return '/assets/dish-bass.jpg';
  if (/粥|汤/.test(title)) return '/assets/dish-congee.jpg';
  if (/面|粉|米线|乌冬/.test(title)) return '/assets/takeout-beef-noodle.jpg';
  if (/白菜|青菜|生菜|菠菜|菜心|豆腐|花菜|茄子/.test(title)) return '/assets/dish-veggie-pot.jpg';
  if (/黄瓜|木耳|凉拌/.test(title)) return '/assets/takeout-cucumber.jpg';
  return catDef.img;
}

function walkMd(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkMd(full, out);
    else if (ent.isFile() && ent.name.endsWith('.md')) out.push(full);
  }
  return out;
}

function inferIngCat(name) {
  if (/油麦菜|油菜|青菜|生菜|白菜|娃娃菜|菠菜|菜心|西兰花|萝卜|番茄|西红柿|黄瓜|南瓜|芦笋|豆芽|木耳|菇|笋|茄子|土豆|青椒|花菜|包菜|芹菜|冬瓜|藕|豆角|韭菜/.test(name)) return 'veggie';
  if (/盐|油|生抽|老抽|豉油|蚝油|料酒|醋|糖|淀粉|胡椒|花椒|八角|葱|姜|蒜|辣|酱|底料|鸡精|鲜|芝麻|孜然/.test(name)) return 'seasoning';
  if (/鱼|虾|鸡|牛|猪|肉|蛋|排骨|肥牛|三文鱼|里脊|培根|蛤|蟹|鸭|羊|丸|火腿/.test(name)) return 'protein';
  if (/豆腐|粉丝|米|面|饭|粉条|紫薯|红薯|玉米|燕麦|年糕|饺子|腐竹/.test(name)) return 'staple';
  return 'veggie';
}

function evalSleep(title, text) {
  let s = 5;
  if (/油炸|炸|红烧肉|回锅肉|水煮肉|麻辣香锅|火锅|重油|辣子鸡|毛血旺|小龙虾|烧烤/.test(title + text)) s -= 2;
  if (/干辣椒|小米辣|花椒|豆瓣酱|麻辣|爆辣|泡椒/.test(text)) s -= 1;
  if (/清蒸|白灼|凉拌|蒸|粥|汤|水煮|蒜蓉/.test(title)) s = Math.min(5, s + 1);
  return Math.max(1, Math.min(5, s));
}

const dishesRoot = path.join(SRC_ROOT, 'HowToCook', 'dishes');
const catalog = [];

for (const [folder, catDef] of Object.entries(CAT_MAP)) {
  const dir = path.join(dishesRoot, folder);
  if (!fs.existsSync(dir)) continue;
  const files = walkMd(dir);

  for (const file of files) {
    const md = fs.readFileSync(file, 'utf8');
    const titleMatch = md.match(/^#\s+(.+?)(?:的做法)?\s*$/m);
    const title = (titleMatch ? titleMatch[1] : path.basename(file, '.md')).replace(/的做法$/, '').trim();
    if (!title || title.length > 26) continue;

    // Extract ingredients from "必备原料" / "计算" section
    const ingSec = md.match(/##\s*(?:必备原料和工具|计算)[\s\S]*?(?=\n##\s|$)/g)?.join('\n') || '';
    const ingredients = [];
    const seenIng = new Set();
    for (const line of ingSec.split(/\r?\n/)) {
      const m = line.match(/^[-*]\s+([^\n]+)/);
      if (!m) continue;
      const raw = m[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').trim();
      if (!raw || /锅|铲|碗|盘|烤箱|微波炉|刀具|砧板|空气炸锅|燃气/.test(raw) && !/空气炸锅/.test(title)) continue;
      const amtM = raw.match(/^([\u4e00-\u9fa5A-Za-z0-9/]+?)\s*[:：=]?\s*([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z\u4e00-\u9fa5]*)/);
      if (amtM && amtM[1].length <= 12) {
        const name = amtM[1].trim();
        if (!seenIng.has(name)) {
          seenIng.add(name);
          ingredients.push({ name, amount: Number(amtM[2]), unit: amtM[3] || 'g', category: inferIngCat(name) });
        }
      } else {
        const simple = raw.split(/[（(：:，,]/)[0].trim();
        if (simple && simple.length <= 10 && !seenIng.has(simple) && !/每份|建议|注意|可以/.test(simple)) {
          seenIng.add(simple);
          ingredients.push({ name: simple, amount: null, unit: '适量', category: inferIngCat(simple) });
        }
      }
      if (ingredients.length >= 10) break;
    }

    // Extract steps from "## 操作" section
    const stepSec = md.match(/##\s*操作[\s\S]*?(?=\n##\s|$)/)?.[0] || '';
    const steps = [];
    for (const line of stepSec.split(/\r?\n/)) {
      const m = line.match(/^(?:[-*]|\d+[.、)])\s+(.+)/);
      if (!m) continue;
      const clean = m[1].replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').trim();
      if (clean.length >= 6) steps.push(clean.slice(0, 120));
      if (steps.length >= 7) break;
    }
    if (steps.length < 2 || ingredients.length < 2) continue;

    const timeM = md.match(/(\d+)\s*分钟/);
    const cookMinutes = timeM ? Math.max(8, Math.min(90, Number(timeM[1]))) : 20;
    const sleepScore = evalSleep(title, md);
    const tags = [catDef.label];
    if (sleepScore >= 4) tags.push('大睡友好');
    if (cookMinutes <= 18) tags.push('15分钟快手');
    if (catDef.pro >= 30) tags.push('薄肌高蛋白');
    if (catDef.veg >= 220) tags.push('大菜达标');

    catalog.push({
      id: `htc-${catalog.length + 1}`,
      title,
      subtitle: `${catDef.label} · HowToCook 精准克数开源菜谱`,
      source: 'HowToCook (Unlicense)',
      category: catDef.label,
      servings: 2,
      cookMinutes,
      calories: catDef.label === '素菜' ? 240 : catDef.label === '荤菜' ? 450 : 340,
      proteinGrams: catDef.pro,
      veggieGrams: catDef.veg,
      sleepScore,
      sleepTip:
        sleepScore >= 4
          ? '做法清爽温和，控制用油后非常适合晚饭睡前 3 小时食用。'
          : '偏重口或油脂较高，建议安排在午餐享用，或点击一键魔改「大睡清淡版」。',
      tags: [...new Set(tags)].slice(0, 4),
      emoji: catDef.emoji,
      image: pickBetterImage(title, catDef),
      ingredients,
      steps,
    });
  }
}

fs.writeFileSync(path.join(OUT_DIR, 'howtocook-catalog.json'), JSON.stringify(catalog));
const catKb = Math.round(fs.statSync(path.join(OUT_DIR, 'howtocook-catalog.json')).size / 1024);

console.log(JSON.stringify({ cnFoodsCount: foods.length, cnFoodsKb: foodKb, howToCookCount: catalog.length, howToCookKb: catKb }));
