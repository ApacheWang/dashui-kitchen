export const DELIVERY_PLATFORMS = [
  {
    id: 'meituan',
    name: '美团外卖',
    badge: '美',
    color: '#FFB000',
    textColor: '#241D18',
    scheme: (q) => `meituanwaimai://waimai.meituan.com/search?query=${encodeURIComponent(q)}`,
    webUrl: (q) => `https://h5.waimai.meituan.com/waimai/mindex/search?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'eleme',
    name: '淘宝闪购/饿了么',
    badge: '饿',
    color: '#0085FF',
    textColor: '#FFFFFF',
    scheme: (q) => `eleme://search?keyword=${encodeURIComponent(q)}`,
    webUrl: (q) => `https://h5.ele.me/msite/search/?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'jd',
    name: '京东秒送',
    badge: '京',
    color: '#E1251B',
    textColor: '#FFFFFF',
    scheme: (q) => `openapp.jdmobile://virtual?params=${encodeURIComponent(JSON.stringify({ category: 'jump', des: 'search', keyWord: q }))}`,
    webUrl: (q) => `https://so.m.jd.com/ware/search.action?keyword=${encodeURIComponent(q)}`,
  },
];

export const GROCERY_PLATFORMS = [
  {
    id: 'hema',
    name: '盒马',
    color: '#00A0E9',
    webUrl: (q) => `https://s.taobao.com/search?q=${encodeURIComponent('盒马 ' + q)}`,
  },
  {
    id: 'meituan-maicai',
    name: '小象超市/美团买菜',
    color: '#23B26D',
    webUrl: (q) => `https://h5.waimai.meituan.com/waimai/mindex/search?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'dingdong',
    name: '叮咚买菜',
    color: '#46B348',
    webUrl: (q) => `https://www.100.me/?q=${encodeURIComponent(q)}`,
  },
];

export const SLEEP_FRIENDLY_TAKEOUTS = [
  {
    id: 'to-chaoshan-beef',
    name: '潮汕鲜牛肉粿条/汤粉 + 额外白灼生菜',
    image: '/assets/takeout-beef-noodle.jpg',
    searchKeyword: '潮汕牛肉粿条',
    budget: '¥28–38',
    etaMinutes: 28,
    proteinGrams: 36,
    veggieGrams: 220,
    calories: 460,
    sleepScore: 5,
    moods: ['tired', 'late', 'protein', 'warm'],
    orderNote: '备注：汤粉分装，不要炸蒜酥和重油，加一份清烫生菜，不要辣椒油。',
    reason: '清汤鲜牛肉高蛋白、极低油脂，胃排空快，晚上吃了暖胃又不耽误 23 点入睡。',
    avoid: '避开沙茶酱蘸太多、避免加点炸腐皮或牛杂重油拼盘。',
  },
  {
    id: 'to-cantonese-steam',
    name: '广式蒸排骨/蒸鸡滑蛋饭 + 白灼菜心',
    image: '/assets/takeout-steam.jpg',
    searchKeyword: '广式蒸菜 白灼菜心',
    budget: '¥25–35',
    etaMinutes: 30,
    proteinGrams: 32,
    veggieGrams: 260,
    calories: 510,
    sleepScore: 5,
    moods: ['tired', 'veggie', 'budget', 'warm'],
    orderNote: '备注：米饭半份即可，菜心少淋油，蒸肉少放咸汁。',
    reason: '纯蒸制法几乎零反式脂肪与刺激香料，轻松补足大菜和蛋白质，性价比高。',
    avoid: '避开腊味双拼（高脂高盐）和梅菜扣肉。',
  },
  {
    id: 'to-poke-warm',
    name: '温热轻食谷物碗（鸡胸/三文鱼 + 西兰花 + 糙米）',
    image: '/assets/takeout-poke.jpg',
    searchKeyword: '轻食 鸡胸肉 温沙拉',
    budget: '¥30–42',
    etaMinutes: 25,
    proteinGrams: 42,
    veggieGrams: 300,
    calories: 430,
    sleepScore: 5,
    moods: ['protein', 'veggie', 'tired'],
    orderNote: '备注：酱汁分装（优先选油醋汁/焙煎芝麻少量），蔬菜尽量选温热烤蔬菜。',
    reason: '一碗同时达成薄肌高蛋白 + 大菜理论双指标，热量透明不踩雷。',
    avoid: '胃寒或临近睡前尽量别点全冰冷生沙拉和重蛋黄千岛酱。',
  },
  {
    id: 'to-malatang-clear',
    name: '清汤/番茄汤麻辣烫自选（绿叶菜+菌菇+豆腐+虾滑/肥牛）',
    image: '/assets/takeout-ramen.jpg',
    searchKeyword: '番茄汤 麻辣烫',
    budget: '¥24–34',
    etaMinutes: 26,
    proteinGrams: 30,
    veggieGrams: 380,
    calories: 440,
    sleepScore: 4,
    moods: ['veggie', 'budget', 'warm'],
    orderNote: '备注：只要番茄清汤/骨汤底，完全不要红油麻酱，少放盐，汤不用喝完。',
    reason: '打工人在外卖里一次性吃够 350g+ 大菜的最强作弊法，自由控制肉菜比例。',
    avoid: '绝对避开牛油麻辣锅底、厚麻酱、油炸豆泡、淀粉丸子和方便面。',
  },
  {
    id: 'to-congee-egg',
    name: '皮蛋瘦肉粥 / 鲜虾干贝粥 + 凉拌木耳 + 水煮蛋',
    image: '/assets/dish-congee.jpg',
    searchKeyword: '潮汕砂锅粥 瘦肉粥',
    budget: '¥22–32',
    etaMinutes: 25,
    proteinGrams: 24,
    veggieGrams: 150,
    calories: 360,
    sleepScore: 5,
    moods: ['late', 'budget', 'warm'],
    orderNote: '备注：少油少胡椒，加一个白水煮蛋/卤蛋补充蛋白质，别配油条。',
    reason: '超过 20:00 才吃晚饭时的终极救场方案，轻盈暖胃、不胀气不反酸。',
    avoid: '避开配油条、炸春卷、重咸咸菜。',
  },
  {
    id: 'to-cvs-combo',
    name: '便利店/闪购 15 分钟极速组合：即食鸡胸 + 茶叶蛋 + 圣女果 + 无糖酸奶',
    image: '/assets/takeout-cucumber.jpg',
    searchKeyword: '即食鸡胸肉 圣女果 酸奶',
    budget: '¥20–28',
    etaMinutes: 18,
    proteinGrams: 38,
    veggieGrams: 200,
    calories: 340,
    sleepScore: 5,
    moods: ['late', 'protein', 'budget'],
    orderNote: '外卖超市/便利店闪送最快 15 分钟送到，开袋即吃不刷碗。',
    reason: '距离大睡只剩 2～2.5 小时又饿得慌？这是最快的薄肌+大睡零失误组合。',
    avoid: '别顺手加购关东煮重油蘸料、烤肠或含糖奶茶。',
  },
];

export function runLocalFoodAgent({
  mode = 'auto', // 'auto' | 'cook' | 'takeout' | 'late'
  budget = 35,
  userNote = '',
  rhythm,
  todayStats,
  recipes,
  settings,
}) {
  const veggieGap = Math.max(0, (settings.veggieGoalG || 400) - (todayStats.veggieG || 0));
  const proteinGap = Math.max(0, (settings.proteinGoalG || 70) - (todayStats.proteinG || 0));
  const waterGap = Math.max(0, (settings.waterGoalMl || 2000) - (todayStats.waterMl || 0));
  const minsToCutoff = rhythm.minsToDinnerCutoff;

  const isTightTime = minsToCutoff <= 50;
  const isPastCutoff = minsToCutoff <= 0;

  let chosenChannel = mode;
  if (mode === 'auto') {
    if (/外卖|懒|累|加班|不动|不洗碗|点单/.test(userNote)) {
      chosenChannel = 'takeout';
    } else if (/自己做|下厨|冰箱|开火/.test(userNote)) {
      chosenChannel = 'cook';
    } else if (isPastCutoff || isTightTime) {
      chosenChannel = 'takeout';
    } else {
      chosenChannel = 'cook';
    }
  }

  // Score takeout candidates
  const scoredTakeouts = SLEEP_FRIENDLY_TAKEOUTS.map((item) => {
    let score = item.sleepScore * 10;
    if (isPastCutoff && item.moods.includes('late')) score += 25;
    if (veggieGap >= 180 && item.veggieGrams >= 250) score += 16;
    if (proteinGap >= 30 && item.proteinGrams >= 34) score += 16;
    if (budget <= 30 && item.moods.includes('budget')) score += 12;
    if (/粥|汤|暖/.test(userNote) && item.moods.includes('warm')) score += 20;
    if (/减脂|蛋白|薄肌|健身/.test(userNote) && item.moods.includes('protein')) score += 20;
    if (/快|急|马上/.test(userNote) && item.etaMinutes <= 25) score += 15;
    if (/菜|素|纤维/.test(userNote) && item.veggieGrams >= 260) score += 18;
    return { ...item, _score: score };
  }).sort((a, b) => b._score - a._score);

  // Score cook candidates
  const scoredRecipes = [...recipes]
    .map((r) => {
      let score = (r.sleepScore || 3) * 12;
      if (r.cookMinutes <= 20) score += 14;
      if (veggieGap >= 150 && (r.veggieGrams || 0) >= 250) score += 15;
      if (proteinGap >= 25 && (r.proteinGrams || 0) >= 30) score += 15;
      if (/炸锅|懒|少洗碗/.test(userNote) && (r.tags || []).includes('空气炸锅')) score += 20;
      if (/汤|粥|暖/.test(userNote) && /煲|粥|汤|炖/.test(r.title)) score += 18;
      return { ...r, _score: score };
    })
    .sort((a, b) => b._score - a._score);

  let diagnosis = '';
  if (isPastCutoff) {
    diagnosis = `现在距离目标大睡（${settings.bedtime}）已不足 ${settings.dinnerGapHours} 小时！Agent 判定优先「极简轻食/易消化救急」，避免胃加班影响深睡。`;
  } else if (isTightTime) {
    diagnosis = `距最晚放下筷子仅剩约 ${Math.max(1, Math.round(minsToCutoff))} 分钟，来不及慢炖，推荐 25 分钟内能吃上的极速方案。`;
  } else {
    diagnosis = `距离晚饭红线时间充裕。你今天还差约 ${veggieGap}g 大菜、${proteinGap}g 蛋白质${waterGap > 0 ? `，大水还差 ${waterGap}ml` : '，大水已达标'}。`;
  }

  return {
    channel: chosenChannel,
    diagnosis,
    gaps: { veggieGap, proteinGap, waterGap },
    topTakeouts: scoredTakeouts.slice(0, 3),
    topRecipes: scoredRecipes.slice(0, 2),
    avoidList: ['重油麻辣香锅/水煮肉片（易反酸失眠）', '含糖奶茶/晚间冰美式（打碎深睡周期）', '烧烤炸鸡宵夜（胃排空超 4 小时）'],
  };
}
