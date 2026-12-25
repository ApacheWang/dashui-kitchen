import { evaluateSleepScore } from './rhythm.js';
import { inferCategory } from './grocery.js';
import { isNativeApp } from './native-bridge.js';

function hasCustomAiConfig(aiSettings) {
  return Boolean(aiSettings?.baseUrl?.trim() && aiSettings?.model?.trim());
}

async function callOpenAiCompatible(aiSettings, messages, temperature = 0.4) {
  const baseUrl = (aiSettings.baseUrl || '').trim().replace(/\/+$/, '');
  const model = (aiSettings.model || '').trim();
  const apiKey = (aiSettings.apiKey || '').trim();

  if (!isNativeApp() && aiSettings.useProxy !== false) {
    const res = await fetch('/api/ai-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl, apiKey, model, messages, temperature }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || data.error || `AI 请求失败 (${res.status})`);
    }
    const msg = data.choices?.[0]?.message;
    const content = msg?.content || '';
    const reasoning = msg?.reasoning_content || '';
    if (!content && !reasoning) throw new Error('模型未返回有效内容');
    return { content: content || reasoning, reasoning };
  }

  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages, temperature }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.error || `AI 直连失败 (${res.status})`);
  }
  const msg = data.choices?.[0]?.message;
  const content = msg?.content || '';
  const reasoning = msg?.reasoning_content || '';
  if (!content && !reasoning) throw new Error('模型未返回有效内容');
  return { content: content || reasoning, reasoning };
}

export async function chatWithLongevityAgent({ userText, history = [], rhythm, stats, settings }) {
  if (!hasCustomAiConfig(settings?.ai)) {
    return null;
  }

  const sysPrompt = `你是「大睡食堂」手机端更好的生活 Agent（理念：电脑端 Agent 负责 Coding，手机端 Agent 负责帮助人们更好的生活，管好饮食、喝水与睡眠）。
用户此刻实时身体状态：
- 目标大睡时间：${settings.bedtime}（晚饭最晚封筷线：${rhythm.milestones[2]?.time}，距大睡还有 ${Math.round(rhythm.minsToBed)} 分钟）
- 今日喝水：${stats.waterMl} / ${settings.waterGoalMl} ml
- 今日蔬菜：${stats.veggieG} / ${settings.veggieGoalG} g
- 今日蛋白：${stats.proteinG} / ${settings.proteinGoalG} g
- 封筷状态：${stats.dinnerDone ? '已封筷' : '未封筷'}，大睡打卡：${stats.sleepReady ? '已打卡' : '未打卡'}

请用温暖、干练、不啰嗦的口吻回复用户，并根据用户意图决定是否触发 App 原生工具。
必须严格只输出 JSON（不要 markdown 代码块）：
{
  "reply": "给用户的自然语言回复（60~140字，简洁有温度、贴合当前身体数据）",
  "tool": "none | add_water | add_veggie | add_protein | checkin_dinner | checkin_sleep | recommend_takeout | recommend_cook | generate_fridge | show_grocery | open_poster | auto_order",
  "args": {
    "ml": 250,
    "grams": 150,
    "budget": 35,
    "query": "关键词或偏好",
    "platform": "meituan | eleme | jd",
    "keyword": "潮汕牛肉粿条",
    "orderNote": "少油少盐免辣，加一份青菜"
  }
}
规则：
- 用户想点外卖/太累不想做饭 -> tool="recommend_takeout"（如果用户明确说“立刻帮我自动点美团xxx” -> tool="auto_order"）
- 用户想自己做饭/求菜谱 -> tool="recommend_cook"
- 用户报出冰箱剩菜 -> tool="generate_fridge" 且 args.query 填剩菜名
- 用户说喝了水 -> tool="add_water" 且 args.ml 填毫升数
- 用户闲聊养生/失眠/能不能喝咖啡/怎么吃长寿 -> tool="none"，认真专业作答。`;

  const recentMsgs = history
    .slice(-6)
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.text || '').slice(0, 300) }))
    .filter((m) => m.content);

  const { content, reasoning } = await callOpenAiCompatible(
    settings.ai,
    [{ role: 'system', content: sysPrompt }, ...recentMsgs, { role: 'user', content: userText }],
    0.45
  );

  try {
    const parsed = extractJsonObject(content);
    return {
      reply: String(parsed.reply || '').trim() || content.trim(),
      tool: String(parsed.tool || 'none'),
      args: parsed.args && typeof parsed.args === 'object' ? parsed.args : {},
      reasoning,
      model: settings.ai.model,
    };
  } catch {
    return {
      reply: content.trim(),
      tool: 'none',
      args: {},
      reasoning,
      model: settings.ai.model,
    };
  }
}

function extractJsonObject(text) {
  const cleaned = String(text)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型返回格式不是有效 JSON');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

function pickDishImage(title = '') {
  if (/三文鱼/.test(title)) return '/assets/dish-salmon.jpg';
  if (/鱼/.test(title)) return '/assets/dish-bass.jpg';
  if (/虾/.test(title)) return '/assets/dish-shrimp.jpg';
  if (/鸡/.test(title)) return '/assets/dish-chicken-broccoli.jpg';
  if (/番茄|西红柿/.test(title)) return '/assets/dish-tomato-tofu.jpg';
  if (/牛|猪|肉/.test(title)) return '/assets/dish-beef-radish.jpg';
  if (/粥/.test(title)) return '/assets/dish-congee.jpg';
  if (/白菜|青菜|豆腐|时蔬/.test(title)) return '/assets/dish-veggie-pot.jpg';
  return '/assets/takeout-steam.jpg';
}

function sanitizeRecipeObject(raw, fallbackSource = 'AI 解析') {
  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients
        .map((ing) => ({
          name: String(ing.name || '').trim(),
          amount: ing.amount === null || ing.amount === '' ? null : Number(ing.amount) || null,
          unit: String(ing.unit || '').trim(),
          category: ing.category || inferCategory(ing.name || ''),
        }))
        .filter((i) => i.name)
    : [];

  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s) => String(s).replace(/^\d+[.、)）]\s*/, '').trim()).filter(Boolean)
    : [];

  const recipe = {
    id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(raw.title || '未命名家常菜').trim(),
    subtitle: String(raw.subtitle || 'AI 整理 · 可随时编辑').trim(),
    source: String(raw.source || fallbackSource).trim(),
    servings: Math.max(1, Math.min(10, Number(raw.servings) || 2)),
    cookMinutes: Math.max(5, Math.min(180, Number(raw.cookMinutes) || 20)),
    calories: Math.max(80, Number(raw.calories) || 380),
    proteinGrams: Math.max(0, Number(raw.proteinGrams) || estimateProtein(ingredients)),
    veggieGrams: Math.max(0, Number(raw.veggieGrams) || estimateVeggies(ingredients)),
    tags: Array.isArray(raw.tags) && raw.tags.length ? raw.tags.slice(0, 4) : ['家常菜'],
    emoji: raw.emoji || pickEmoji(raw.title || ''),
    image: raw.image || pickDishImage(raw.title || ''),
    accentColor: '#D95D39',
    ingredients,
    steps: steps.length ? steps : ['准备好全部食材洗净切配。', '按先难熟后易熟的顺序烹制至熟透，调味即可出锅。'],
    createdAt: new Date().toISOString(),
  };

  const evaluated = evaluateSleepScore(recipe);
  recipe.sleepScore = Number(raw.sleepScore) >= 1 && Number(raw.sleepScore) <= 5 ? Number(raw.sleepScore) : evaluated.sleepScore;
  recipe.sleepTip = raw.sleepTip || evaluated.sleepTip;

  if (recipe.sleepScore >= 4 && !recipe.tags.includes('大睡友好')) {
    recipe.tags.unshift('大睡友好');
  }
  if (recipe.veggieGrams >= 250 && !recipe.tags.includes('大菜达标')) {
    recipe.tags.push('大菜达标');
  }
  if (recipe.proteinGrams >= 30 && !recipe.tags.includes('薄肌高蛋白')) {
    recipe.tags.push('薄肌高蛋白');
  }
  recipe.tags = [...new Set(recipe.tags)].slice(0, 4);
  return recipe;
}

function estimateVeggies(ingredients) {
  let total = 0;
  for (const i of ingredients) {
    if (i.category === 'veggie') {
      if (i.unit === 'g' || i.unit === '克') total += Number(i.amount) || 120;
      else if (i.unit === '个' || i.unit === '根' || i.unit === '颗') total += (Number(i.amount) || 1) * 140;
      else total += 120;
    }
  }
  return Math.min(800, Math.round(total));
}

function estimateProtein(ingredients) {
  let total = 0;
  for (const i of ingredients) {
    if (i.category === 'protein') {
      if (/蛋/.test(i.name)) total += (Number(i.amount) || 2) * 7;
      else if (i.unit === 'g' || i.unit === '克') total += Math.round((Number(i.amount) || 150) * 0.2);
      else total += 28;
    } else if (/豆腐/.test(i.name)) {
      total += 18;
    }
  }
  return Math.min(120, Math.round(total));
}

function pickEmoji(title) {
  if (/鱼|三文鱼/.test(title)) return '🐟';
  if (/虾/.test(title)) return '🦐';
  if (/鸡/.test(title)) return '🍗';
  if (/牛|肥牛/.test(title)) return '🥩';
  if (/猪|肉/.test(title)) return '🍖';
  if (/番茄|西红柿/.test(title)) return '🍅';
  if (/蛋/.test(title)) return '🥚';
  if (/粥|汤|煲/.test(title)) return '🍲';
  if (/面|粉/.test(title)) return '🍜';
  return '🥘';
}

export async function parseRecipeInput({ text, url, imageDataUrl, aiSettings }) {
  let workingText = (text || '').trim();
  let sourceLabel = '手动/文本导入';

  // If input looks like a URL (or url passed), try backend fetch first
  const detectedUrl = url?.trim() || (workingText.match(/https?:\/\/[^\s]+/)?.[0] || '');
  if (detectedUrl && workingText.length < 180) {
    try {
      const fetchRes = await fetch('/api/fetch-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: detectedUrl }),
      });
      const fetched = await fetchRes.json();
      if (fetchRes.ok && (fetched.text || fetched.description || fetched.title)) {
        sourceLabel = new URL(fetched.url || detectedUrl).hostname.replace(/^www\./, '');
        workingText = [fetched.title, fetched.description, fetched.ldJson, fetched.text].filter(Boolean).join('\n\n');
      } else if (!workingText || workingText === detectedUrl) {
        throw new Error(fetched.error || '无法读取该链接，请直接复制原文文案或上传截图');
      }
    } catch (err) {
      if (!workingText || workingText === detectedUrl) {
        throw err;
      }
    }
  }

  // Real LLM path if user configured API
  if (hasCustomAiConfig(aiSettings)) {
    const systemPrompt = `你是「大睡食堂」的中文菜谱结构化专家。将用户给的食谱文案/网页内容/截图整理为严格 JSON（不要任何 markdown 代码块和多余解释）：
{
  "title": "菜名",
  "subtitle": "一句简短卖点（如：15分钟快手·清淡助眠）",
  "source": "来源平台或作者",
  "servings": 2,
  "cookMinutes": 20,
  "calories": 380,
  "proteinGrams": 32,
  "veggieGrams": 260,
  "sleepScore": 1到5整数（重油重辣宵夜给1-2，温和清淡易消化给4-5）,
  "sleepTip": "结合睡前3小时饮食原则的一句实用建议",
  "tags": ["从 大睡友好/薄肌高蛋白/大菜达标/15分钟快手/空气炸锅/省钱防浪费 中选2-4个"],
  "ingredients": [{"name":"食材名","amount":数字或null,"unit":"单位如g/个/勺/适量","category":"veggie|protein|staple|dairy|seasoning"}],
  "steps": ["精炼可照做的步骤1，保留关键分钟数和火候"]
}`;

    const userContent = imageDataUrl
      ? [
          { type: 'text', text: workingText || '请识别这张菜谱截图中的菜名、食材用量和步骤，整理为结构化 JSON。' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : `请提取下面内容中的菜谱信息：\n\n${workingText.slice(0, 8000)}`;

    const rawReply = await callOpenAiCompatible(aiSettings, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ]);
    const parsed = extractJsonObject(rawReply.content);
    return { recipe: sanitizeRecipeObject(parsed, sourceLabel), mode: 'llm' };
  }

  // Offline smart Chinese parser (zero API key required!)
  if (imageDataUrl && !workingText) {
    throw new Error('识别菜谱截图需要填入支持视觉的模型 API（在「设置」中填入兼容 OpenAI 的 Key，如通义千问/GPT/Gemini），或直接粘贴文案离线秒解析！');
  }
  return { recipe: parseChineseRecipeOffline(workingText, sourceLabel), mode: 'offline' };
}

export function parseChineseRecipeOffline(rawText, fallbackSource = '离线智能解析') {
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    throw new Error('请粘贴食谱文案或链接');
  }

  let title = lines[0]
    .replace(/^[【\[#\s]+|[】\]#\s]+$/g, '')
    .replace(/^(菜谱|食谱|做法)[:：]?\s*/, '')
    .slice(0, 28);

  const sourceLine = lines.find((l) => /^来源[:：]/.test(l));
  const source = sourceLine ? sourceLine.replace(/^来源[:：]\s*/, '') : fallbackSource;

  const servingsMatch = rawText.match(/(\d+)\s*人份/);
  const servings = servingsMatch ? Number(servingsMatch[1]) : 2;

  const timeMatch = rawText.match(/(?:耗时|时间|用时)[:：]?\s*(\d+)\s*分钟/) || rawText.match(/(\d+)\s*分钟搞定/);
  const cookMinutes = timeMatch ? Number(timeMatch[1]) : 20;

  const ingredients = [];
  const steps = [];
  let section = 'auto';

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^(来源|份量|耗时)/.test(line)) continue;
    if (/^(食材|准备食材|用料|配料|材料)/.test(line)) {
      section = 'ingredients';
      continue;
    }
    if (/^(做法|步骤|烹饪步骤|制作步骤)/.test(line)) {
      section = 'steps';
      continue;
    }

    if (section === 'steps' || /^\d+[.、)）]/.test(line)) {
      section = 'steps';
      steps.push(line.replace(/^\d+[.、)）]\s*/, '').trim());
      continue;
    }

    // Try matching ingredient line: "番茄 2个（约300g）" or "盐：少许"
    const cleaned = line.replace(/^[-•·*]\s*/, '');
    const m = cleaned.match(/^([\u4e00-\u9fa5A-Za-z0-9]+)\s*[:：]?\s*([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z\u4e00-\u9fa5]*)/);
    if (m && (section === 'ingredients' || cleaned.length <= 24)) {
      ingredients.push({
        name: m[1].trim(),
        amount: Number(m[2]),
        unit: (m[3] || '').trim(),
        category: inferCategory(m[1]),
      });
      continue;
    }

    const mLoose = cleaned.match(/^([\u4e00-\u9fa5A-Za-z]+)\s*[:：\s]+(少许|适量|半个|一把|几片|若干)/);
    if (mLoose && section === 'ingredients') {
      ingredients.push({
        name: mLoose[1].trim(),
        amount: null,
        unit: mLoose[2].trim(),
        category: inferCategory(mLoose[1]),
      });
    } else if (section === 'ingredients' && cleaned.length <= 16) {
      ingredients.push({
        name: cleaned,
        amount: null,
        unit: '适量',
        category: inferCategory(cleaned),
      });
    } else if (line.length > 16) {
      steps.push(line);
    }
  }

  return sanitizeRecipeObject(
    {
      title: title || '导入的家常菜',
      subtitle: `${cookMinutes}分钟 · 本地引擎即时整理`,
      source,
      servings,
      cookMinutes,
      ingredients,
      steps,
    },
    source
  );
}

export async function generateFridgeRecipe({ fridgeItems, aiSettings }) {
  const clean = String(fridgeItems || '').trim();
  if (!clean) throw new Error('先输入你冰箱里剩下的食材，比如：半颗白菜、2个鸡蛋、嫩豆腐');

  if (hasCustomAiConfig(aiSettings)) {
    const prompt = `我冰箱里现在有这些食材：${clean}。
请遵循「大睡理论」（晚饭清淡易消化、20分钟内搞定、尽量少洗碗、蔬菜和蛋白兼顾），只用这些食材加家里常见基础调料，设计一道好吃的家常菜，严格输出 JSON：
{
  "title": "菜名",
  "subtitle": "一句卖点",
  "servings": 2,
  "cookMinutes": 15,
  "calories": 340,
  "proteinGrams": 28,
  "veggieGrams": 280,
  "sleepScore": 5,
  "sleepTip": "睡前食用建议",
  "tags": ["大睡友好", "省钱防浪费", "15分钟快手"],
  "ingredients": [{"name":"食材","amount":数字或null,"unit":"单位","category":"veggie|protein|staple|dairy|seasoning"}],
  "steps": ["步骤1", "步骤2"]
}`;
    const reply = await callOpenAiCompatible(aiSettings, [{ role: 'user', content: prompt }], 0.6);
    return { recipe: sanitizeRecipeObject(extractJsonObject(reply.content), 'AI 冰箱清库存'), mode: 'llm' };
  }

  // Offline deterministic fridge composer
  const items = clean
    .split(/[,，、\s\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 8);

  const mainTitle = items.slice(0, 3).join('') + '暖胃一锅焖';
  const ingredients = items.map((raw) => {
    const m = raw.match(/^([0-9半两一二三四五]+)?([个颗块根把盒袋斤克g]+)?(.+)$/);
    const name = m ? m[3].trim() : raw;
    return {
      name: name || raw,
      amount: inferCategory(name) === 'veggie' ? 200 : 150,
      unit: 'g',
      category: inferCategory(name),
    };
  });
  ingredients.push(
    { name: '大蒜', amount: 2, unit: '瓣', category: 'seasoning' },
    { name: '生抽', amount: 1.5, unit: '勺', category: 'seasoning' },
    { name: '蚝油', amount: 0.5, unit: '勺', category: 'seasoning' },
    { name: '盐', amount: 0.5, unit: '小勺', category: 'seasoning' }
  );

  const recipe = sanitizeRecipeObject(
    {
      title: mainTitle,
      subtitle: '冰箱剩菜清库存 · 15分钟不浪费',
      source: '冰箱清库存 · 离线引擎',
      servings: 2,
      cookMinutes: 15,
      sleepScore: 5,
      sleepTip: '用清焖替代重油爆炒，既清掉了冰箱库存，又对晚间睡眠零负担。',
      tags: ['省钱防浪费', '大睡友好', '15分钟快手'],
      ingredients,
      steps: [
        `将 ${items.join('、')} 全部洗净改刀切小块，耐煮的放一起，易熟叶菜单独放。`,
        '锅底刷薄油，爆香蒜末，倒入耐煮食材翻炒 2 分钟逼出香味。',
        '加半碗开水、1.5 勺生抽和半勺蚝油，中小火盖盖焖 6 分钟。',
        '最后放入易熟食材再焖 2 分钟，尝味补少许盐即可直接端锅开吃！',
      ],
    },
    '冰箱清库存'
  );
  return { recipe, mode: 'offline' };
}

export const REWRITE_MODES = [
  { id: 'big-sleep', label: '🌙 大睡友好版', desc: '减油减辣、暖胃易消化、不反酸' },
  { id: 'lean-muscle', label: '💪 薄肌高蛋白版', desc: '拉高优质蛋白、降多余油脂' },
  { id: 'fast-15', label: '⚡ 15分钟快手版', desc: '精简步骤、合并焯炒、下班救急' },
  { id: 'airfryer', label: '🌀 空气炸锅少洗碗版', desc: '零油烟免看火、解放双手' },
];

export async function rewriteRecipe({ recipe, modeId, aiSettings }) {
  const modeMeta = REWRITE_MODES.find((m) => m.id === modeId) || REWRITE_MODES[0];

  if (hasCustomAiConfig(aiSettings)) {
    const prompt = `请将下面这道菜谱改写为「${modeMeta.label}」（目标：${modeMeta.desc}）。
原菜谱 JSON：
${JSON.stringify({
  title: recipe.title,
  servings: recipe.servings,
  cookMinutes: recipe.cookMinutes,
  ingredients: recipe.ingredients,
  steps: recipe.steps,
})}
严格返回改写后的 JSON（字段包含 title, subtitle, servings, cookMinutes, calories, proteinGrams, veggieGrams, sleepScore, sleepTip, tags, ingredients, steps），不要输出任何额外说明。`;
    const reply = await callOpenAiCompatible(aiSettings, [{ role: 'user', content: prompt }], 0.5);
    const rewritten = sanitizeRecipeObject(extractJsonObject(reply.content), `AI 魔改 · ${modeMeta.label}`);
    return { recipe: rewritten, mode: 'llm' };
  }

  // Offline culinary transformation engine
  const next = structuredClone(recipe);
  next.id = `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  next.createdAt = new Date().toISOString();

  if (modeId === 'big-sleep') {
    next.title = `${recipe.title.replace(/（.*?版）$/, '')}（大睡清淡版）`;
    next.subtitle = '减油减辣 70% · 睡前 3 小时安心吃不反酸';
    next.ingredients = recipe.ingredients
      .filter((i) => !/火锅底料|干辣椒|花椒|辣油/.test(i.name))
      .map((i) => {
        if (i.category === 'seasoning' && /食用油|热油|植物油|花生油|菜籽油|橄榄油|红油|香油/.test(i.name) && i.amount) {
          return { ...i, amount: Math.min(i.amount, 1), unit: '勺' };
        }
        if (/豆瓣酱/.test(i.name)) return { ...i, name: '番茄酱/鲜菌菇汁', amount: 1, unit: '勺' };
        return i;
      });
    next.steps = recipe.steps.map((s) =>
      s
        .replace(/80ml热油|热油至冒烟|泼在香料上/g, '少许温香油提味')
        .replace(/火锅底料|豆瓣酱/g, '清鲜菌菇高汤')
        .replace(/干辣椒和花椒/g, '葱花和少许白芝麻')
    );
    next.steps.push('大睡提示：用鲜味替代麻辣重油，出锅撇去表面浮油，尽量在睡前 3 小时吃完。');
    next.calories = Math.round((recipe.calories || 420) * 0.78);
    next.sleepScore = 5;
    next.sleepTip = '已完成大睡友好改写：去掉了刺激性辣油与重油脂，夜间不反酸、更好进入深睡。';
    next.tags = ['大睡友好', '减油减辣', '暖胃易消化'];
  } else if (modeId === 'lean-muscle') {
    next.title = `${recipe.title.replace(/（.*?版）$/, '')}（薄肌高蛋白版）`;
    next.subtitle = '蛋白质 +40% · 穿衣显瘦脱衣有线条';
    next.ingredients = recipe.ingredients.map((i) => {
      if (i.category === 'protein' && i.amount) {
        return { ...i, amount: Math.round(i.amount * 1.4) };
      }
      if (i.category === 'seasoning' && /食用油|热油|植物油|花生油|菜籽油|橄榄油|红油/.test(i.name) && i.amount) {
        return { ...i, amount: 0.5, unit: '勺' };
      }
      return i;
    });
    if (!next.ingredients.some((i) => /鸡胸|虾|蛋|豆腐/.test(i.name))) {
      next.ingredients.unshift({ name: '鸡蛋/鸡胸肉加量', amount: 120, unit: 'g', category: 'protein' });
    }
    next.proteinGrams = Math.round((recipe.proteinGrams || 25) * 1.45);
    next.calories = Math.round((recipe.calories || 380) * 0.95);
    next.steps = [...recipe.steps, '薄肌要点：主食替换为杂粮饭或紫薯 150g，保证训练后优质蛋白吸收。'];
    next.tags = ['薄肌高蛋白', '大睡友好', '低脂增肌'];
  } else if (modeId === 'fast-15') {
    next.title = `${recipe.title.replace(/（.*?版）$/, '')}（15分钟快手版）`;
    next.subtitle = '合并步骤少洗碗 · 下班饿了立刻吃上';
    next.cookMinutes = Math.min(15, recipe.cookMinutes || 15);
    next.steps = [
      '所有食材提前一次切配好，耐煮与易熟分开摆盘（3 分钟）。',
      '采用一锅焖/快炒法：少油爆香葱蒜，先下主食材大火翻炒 4 分钟。',
      '淋入提前兑好的生抽+蚝油+半碗水碗汁，下配菜盖盖焖 5 分钟收汁即成。',
    ];
    next.sleepScore = Math.min(5, (recipe.sleepScore || 4) + 1);
    next.tags = ['15分钟快手', '大睡友好', '下班救急'];
  } else {
    next.title = `${recipe.title.replace(/（.*?版）$/, '')}（空气炸锅版）`;
    next.subtitle = '零油烟不看火 · 放进去就能去洗澡';
    next.cookMinutes = 16;
    next.steps = [
      '主食材与耐烤蔬菜切匀块，拌入生抽、黑胡椒与 1 喷橄榄油抓匀。',
      '空气炸锅垫油纸，铺平食材 180℃ 烤 8 分钟。',
      '拉出炸篮翻面（此时放入易熟绿叶菜或撒蒜末），185℃ 再烤 6 分钟即成，油纸一扔免刷锅！',
    ];
    next.sleepScore = 5;
    next.tags = ['空气炸锅', '零油烟', '大睡友好'];
  }

  return { recipe: next, mode: 'offline' };
}

export function compressImageFile(file, maxSide = 960, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片格式无效'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function createThumbFromDataUrl(dataUrl, maxSide = 320, quality = 0.7) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUrl;
  });
}

const OFFLINE_FOOD_DB = [
  { re: /米饭|白饭|糙米|杂粮饭/, name: '米饭', portion: '约150g(半碗到一碗)', calories: 185, protein: 4, carbs: 40, fat: 0.5, veggie: 0 },
  { re: /面条|牛肉面|汤面|米粉|粿条|河粉/, name: '汤面/粉', portion: '约1碗', calories: 380, protein: 16, carbs: 58, fat: 8, veggie: 50 },
  { re: /粥|小米粥|瘦肉粥|南瓜粥/, name: '养生热粥', portion: '约1碗', calories: 190, protein: 9, carbs: 32, fat: 2.5, veggie: 20 },
  { re: /鸡蛋|水煮蛋|煎蛋|滑蛋|番茄炒蛋|西红柿炒蛋/, name: '鸡蛋/番茄炒蛋', portion: '约1份', calories: 195, protein: 13, carbs: 6, fat: 13, veggie: 80 },
  { re: /鸡胸|鸡肉|白切鸡|烤鸡/, name: '鸡胸/鸡肉', portion: '约150g', calories: 220, protein: 34, carbs: 2, fat: 7, veggie: 0 },
  { re: /牛肉|肥牛|牛腩|牛排/, name: '牛肉', portion: '约150g', calories: 270, protein: 30, carbs: 2, fat: 15, veggie: 0 },
  { re: /鱼|鲈鱼|三文鱼|虾|海鲜/, name: '鱼/虾海鲜', portion: '约150g', calories: 210, protein: 30, carbs: 1, fat: 9, veggie: 0 },
  { re: /猪肉|排骨|五花肉|回锅肉|水煮肉/, name: '猪肉类', portion: '约150g', calories: 340, protein: 22, carbs: 4, fat: 26, veggie: 0 },
  { re: /豆腐|豆干|豆浆/, name: '豆腐/豆制品', portion: '约150g', calories: 130, protein: 12, carbs: 4, fat: 7, veggie: 0 },
  { re: /西兰花|青菜|菜心|生菜|菠菜|白菜|娃娃菜|油麦菜|时蔬|蔬菜|沙拉|黄瓜|番茄|木耳|金针菇/, name: '时令蔬菜', portion: '约200g', calories: 65, protein: 4, carbs: 9, fat: 2, veggie: 200 },
  { re: /奶茶|可乐|甜品|蛋糕|油条|炸鸡|烧烤/, name: '高糖/油炸食物', portion: '约1份', calories: 390, protein: 6, carbs: 48, fat: 19, veggie: 0 },
];

export function inferMealTypeByClock(date = new Date()) {
  const h = date.getHours();
  if (h < 10) return '早餐';
  if (h < 15) return '午餐';
  if (h < 21) return '晚餐';
  return '夜宵/加餐';
}

export async function analyzeMealPhoto({ imageDataUrl, note = '', mealType = '', aiSettings }) {
  const finalMealType = mealType || inferMealTypeByClock();

  if (hasCustomAiConfig(aiSettings) && aiSettings.apiKey?.trim()) {
    const sysPrompt = `你是「大睡食堂」的专业临床营养师与视觉热量估算专家。请仔细查看用户上传的这顿饭照片${note ? `（用户补充说明：${note}）` : ''}，逐一识别盘中/碗里的食物，估算真实合理的重量、热量(kcal)、蛋白质(g)、碳水(g)、脂肪(g)和蔬菜克数(g)，并从「大睡理论（晚饭少油少辣、易消化不反酸）」给出评分与一句实用建议。
必须严格只输出 JSON（不要 markdown 代码块）：
{
  "mealName": "这顿饭的简洁概括名（如：番茄炒蛋配西兰花杂粮饭）",
  "totalCalories": 520,
  "proteinGrams": 32,
  "carbsGrams": 54,
  "fatGrams": 16,
  "veggieGrams": 180,
  "sleepScore": 1到5整数,
  "comment": "50字以内温暖实用的营养与大睡点评",
  "items": [
    {"name": "具体菜名", "portion": "估重如150g", "calories": 210, "protein": 14, "carbs": 8, "fat": 13}
  ]
}`;

    const userContent = imageDataUrl
      ? [
          { type: 'text', text: note ? `这顿是${finalMealType}，补充说明：${note}。请识图拆解每道菜并计算总热量与营养素。` : `这顿是${finalMealType}，请识别照片中的所有食物并估算每项和总计热量、蛋白、碳水、脂肪、蔬菜克数。` },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : `这顿是${finalMealType}，吃的食物是：${note}。请精准拆解每道菜的热量、蛋白质、碳水、脂肪和蔬菜克数。`;

    try {
      const { content, reasoning } = await callOpenAiCompatible(
        aiSettings,
        [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userContent },
        ],
        0.25
      );
      const p = extractJsonObject(content);
      const items = Array.isArray(p.items)
        ? p.items.map((it) => ({
            name: String(it.name || '食物').trim(),
            portion: String(it.portion || '1份').trim(),
            calories: Math.max(0, Math.round(Number(it.calories) || 0)),
            protein: Math.max(0, Math.round(Number(it.protein) || 0)),
            carbs: Math.max(0, Math.round(Number(it.carbs) || 0)),
            fat: Math.max(0, Math.round(Number(it.fat) || 0)),
          }))
        : [];

      const sumCal = items.reduce((s, i) => s + i.calories, 0);
      const sumPro = items.reduce((s, i) => s + i.protein, 0);
      const sumCarb = items.reduce((s, i) => s + i.carbs, 0);
      const sumFat = items.reduce((s, i) => s + i.fat, 0);

      return {
        mode: 'vlm',
        reasoning,
        meal: {
          id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          mealType: finalMealType,
          mealName: String(p.mealName || items.map((i) => i.name).slice(0, 3).join(' + ') || '一顿美食').trim(),
          totalCalories: Math.max(10, Math.round(Number(p.totalCalories) || sumCal || 420)),
          proteinGrams: Math.max(0, Math.round(Number(p.proteinGrams) ?? sumPro)),
          carbsGrams: Math.max(0, Math.round(Number(p.carbsGrams) ?? sumCarb)),
          fatGrams: Math.max(0, Math.round(Number(p.fatGrams) ?? sumFat)),
          veggieGrams: Math.max(0, Math.round(Number(p.veggieGrams) || 0)),
          sleepScore: Math.max(1, Math.min(5, Math.round(Number(p.sleepScore) || 4))),
          comment: String(p.comment || '已识图入账，记得餐后适量喝水、睡前3小时封筷。').trim(),
          items,
          loggedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      // If note provided, fall back gracefully to offline estimator instead of failing!
      if (!note) throw err;
    }
  }

  // Offline Chinese nutrition dictionary estimator
  const text = String(note || '').trim();
  const matched = [];
  for (const row of OFFLINE_FOOD_DB) {
    if (row.re.test(text)) {
      matched.push({ ...row });
    }
  }
  if (!matched.length) {
    matched.push(
      { name: text || '家常简餐', portion: '约1份', calories: 460, protein: 24, carbs: 52, fat: 16, veggie: 140 }
    );
  }
  const totalCalories = matched.reduce((s, i) => s + i.calories, 0);
  const proteinGrams = Math.round(matched.reduce((s, i) => s + i.protein, 0));
  const carbsGrams = Math.round(matched.reduce((s, i) => s + i.carbs, 0));
  const fatGrams = Math.round(matched.reduce((s, i) => s + i.fat, 0));
  const veggieGrams = Math.round(matched.reduce((s, i) => s + i.veggie, 0));
  const isHeavy = /油炸|烧烤|奶茶|火锅|麻辣|重油/.test(text) || fatGrams > 35;

  return {
    mode: 'offline',
    reasoning: '',
    meal: {
      id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mealType: finalMealType,
      mealName: text ? text.slice(0, 20) : matched.map((i) => i.name).join(' + '),
      totalCalories,
      proteinGrams,
      carbsGrams,
      fatGrams,
      veggieGrams,
      sleepScore: isHeavy ? 2 : 4,
      comment: isHeavy
        ? '本餐油脂/糖分偏高，建议配一大杯白水并提前封筷，避免影响夜间深睡。'
        : '已按中餐营养表入账！去设置里填入视觉模型 Key（如 DeepSeek V4.1）即可直接看照片精准识菜算卡路里。',
      items: matched.map(({ name, portion, calories, protein, carbs, fat }) => ({ name, portion, calories, protein, carbs, fat })),
      loggedAt: new Date().toISOString(),
    },
  };
}
