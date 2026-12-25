export const DEFAULT_PANTRY = [
  '盐', '食用油', '橄榄油', '生抽', '老抽', '蚝油', '料酒', '米醋', '陈醋',
  '白糖', '冰糖', '淀粉', '玉米淀粉', '黑胡椒', '白胡椒', '花椒', '八角',
  '香油', '芝麻油', '小葱', '大葱', '生姜', '姜片', '大蒜', '蒜瓣', '小米辣',
  '大米', '清水', '温水', '开水', '鸡精', '松鲜鲜'
];

export const INGREDIENT_CATEGORIES = [
  { id: 'veggie', label: '蔬菜菌菇', emoji: '🥬' },
  { id: 'protein', label: '肉蛋海鲜', emoji: '🥩' },
  { id: 'staple', label: '主食豆制品', emoji: '🍚' },
  { id: 'dairy', label: '奶果坚果', emoji: '🥛' },
  { id: 'seasoning', label: '调料干货', emoji: '🧂' },
];

export const BIG_THEORY_QUOTES = [
  'AI 负责 24 小时卷，你负责 23 点前睡大觉。把更好的身体，留给更强的模型。',
  '弱者喝含糖奶茶，强者拎两升大水。今天也请严肃践行大水理论。',
  '晚饭和枕头隔开 3 小时，胃不加班，前额叶明天才在线。',
  '别在凌晨两点焦虑追新工具了，睡醒一觉，新模型可能已经帮你写完了。',
  '纯过日子三件套：大水喝够、大菜吃足、大觉睡满。',
  '做饭不费脑，买菜不浪费，省下的精力拿去散步、晒太阳、睡大觉。',
];

export const SAMPLE_IMPORT_TEXTS = {
  tomatoBeef: {
    label: '小红书 · 15分钟番茄肥牛豆腐煲',
    text: `【15分钟搞定！低脂高蛋白番茄肥牛豆腐煲，打工人下班必做】
来源：小红书 @纯过日子小厨
份量：2人份 | 耗时：15分钟

食材清单：
番茄 2个（约300g）
肥牛卷 200g
嫩豆腐 1盒（300g）
金针菇 150g
娃娃菜 200g
番茄酱 1勺
生抽 2勺
蚝油 1勺
大蒜 3瓣
小葱 1根
盐 少许

做法步骤：
1. 番茄划十字开水烫1分钟去皮切小块，金针菇去根撕散，娃娃菜切段，嫩豆腐切厚片。
2. 锅里水烧开，肥牛卷加1勺料酒焯水30秒捞出撇去浮沫备用。
3. 锅底喷少许橄榄油，爆香蒜末，倒入番茄块和1勺番茄酱中火炒出沙，约3分钟。
4. 加入500ml清水、2勺生抽、1勺蚝油煮开，依次码入娃娃菜、金针菇和嫩豆腐，中小火炖5分钟。
5. 最后铺上焯好的肥牛卷再煮2分钟，撒上葱花即可出锅！汤汁鲜甜不油腻，晚上吃毫无负担。`
  },
  spicyPork: {
    label: '抖音 · 宵夜重油麻辣水煮肉片（测大睡改写）',
    text: `【巨下饭！香辣过瘾水煮肉片，一碗米饭根本不够】
来源：抖音美食热榜
份量：2人份 | 耗时：25分钟

准备食材：
猪里脊 250g
黄豆芽 200g
油麦菜 150g
火锅底料 50g
郫县豆瓣酱 2勺
干辣椒 15g
花椒 10g
食用油 80ml
蒜末 4瓣
蛋清 1个
淀粉 1勺
生抽 1勺

步骤：
1. 猪里脊切薄片，加蛋清、生抽、淀粉抓匀腌制10分钟。
2. 锅中放少许油炒香豆瓣酱和火锅底料，加水煮沸3分钟，先下黄豆芽和油麦菜烫2分钟捞出垫底。
3. 转小火逐片下入腌好的肉片，定型后煮2分钟连汤倒入碗中。
4. 表面铺满蒜末、干辣椒和花椒，另起锅烧热80ml热油至冒烟，泼在香料上激出香味即成！`
  }
};

export const INITIAL_RECIPES = [
  {
    id: 'r-steamed-bass',
    title: '清蒸鲈鱼配白灼菜心',
    subtitle: '20分钟零油烟 · 大睡友好天花板',
    source: '内置精选 · 大睡食堂',
    servings: 2,
    cookMinutes: 20,
    calories: 390,
    proteinGrams: 46,
    veggieGrams: 300,
    sleepScore: 5,
    sleepTip: '富含色氨酸与优质蛋白、极低油脂，睡前 2.5～3 小时吃完全不反酸，最适合工作日大睡晚餐。',
    tags: ['大睡友好', '薄肌高蛋白', '大菜达标', '20分钟快手'],
    accentColor: '#3F7D58',
    emoji: '🐟',
    image: '/assets/dish-bass.jpg',
    ingredients: [
      { name: '鲜活鲈鱼', amount: 1, unit: '条', category: 'protein' },
      { name: '广东菜心', amount: 300, unit: 'g', category: 'veggie' },
      { name: '蒸鱼豉油', amount: 2, unit: '勺', category: 'seasoning' },
      { name: '生姜', amount: 15, unit: 'g', category: 'seasoning' },
      { name: '小葱', amount: 2, unit: '根', category: 'seasoning' },
      { name: '食用油', amount: 1, unit: '勺', category: 'seasoning' }
    ],
    steps: [
      '鲈鱼洗净擦干水分，鱼背划两刀，鱼肚与盘底铺上姜片和葱段去腥。',
      '蒸锅水烧开后放入鲈鱼，大火足汽蒸 8 分钟，关火后虚蒸 2 分钟。',
      '同时另起小锅烧水，加几滴油和少许盐，放入菜心焯烫 1 分钟捞出摆盘。',
      '倒掉蒸鱼盘中腥水、拣出老葱姜，鱼身铺新葱丝，淋 2 勺蒸鱼豉油和 1 勺热油激香即可。'
    ],
    createdAt: '2026-12-20T10:00:00Z'
  },
  {
    id: 'r-tomato-tofu-egg',
    title: '番茄滑蛋菌菇嫩豆腐煲',
    subtitle: '一锅端少洗碗 · 暖胃助眠经典',
    source: '内置精选 · 大睡食堂',
    servings: 2,
    cookMinutes: 15,
    calories: 320,
    proteinGrams: 28,
    veggieGrams: 380,
    sleepScore: 5,
    sleepTip: '温热易消化、富含植物蛋白与膳食纤维，晚上吃了胃里暖呼呼，特别容易入睡。',
    tags: ['大睡友好', '大菜达标', '15分钟快手', '省钱防浪费'],
    accentColor: '#D95D39',
    emoji: '🍅',
    image: '/assets/dish-tomato-tofu.jpg',
    ingredients: [
      { name: '番茄', amount: 2, unit: '个', category: 'veggie' },
      { name: '鸡蛋', amount: 3, unit: '个', category: 'protein' },
      { name: '嫩豆腐', amount: 300, unit: 'g', category: 'staple' },
      { name: '白玉菇', amount: 150, unit: 'g', category: 'veggie' },
      { name: '菠菜', amount: 120, unit: 'g', category: 'veggie' },
      { name: '生抽', amount: 1.5, unit: '勺', category: 'seasoning' },
      { name: '盐', amount: 1, unit: '小勺', category: 'seasoning' },
      { name: '大蒜', amount: 2, unit: '瓣', category: 'seasoning' }
    ],
    steps: [
      '番茄切小块，嫩豆腐切方块，白玉菇洗净，鸡蛋打散加少许温水搅拌均匀。',
      '少油炒蛋至七分熟嫩滑盛出备用（约 1 分钟）。',
      '同锅爆香蒜片，下番茄块中火翻炒 3 分钟至出红沙，倒入 450ml 开水。',
      '放入嫩豆腐和白玉菇中小火咕嘟 5 分钟，加生抽和盐调味。',
      '最后下菠菜和滑蛋焖 1 分钟即可关火，直接端锅上桌少洗一个盘。'
    ],
    createdAt: '2026-12-20T10:05:00Z'
  },
  {
    id: 'r-chicken-broccoli',
    title: '黑椒嫩煎鸡胸配蒜蓉西兰花',
    subtitle: '薄肌理论标准餐 · 12分钟搞定',
    source: '内置精选 · 薄肌厨房',
    servings: 1,
    cookMinutes: 12,
    calories: 410,
    proteinGrams: 48,
    veggieGrams: 260,
    sleepScore: 4,
    sleepTip: '高蛋白低脂，建议搭配半碗杂粮饭或紫薯作为优质慢碳，帮助色氨酸入脑更好入睡。',
    tags: ['薄肌高蛋白', '大睡友好', '15分钟快手'],
    accentColor: '#C68B2C',
    emoji: '🍗',
    image: '/assets/dish-chicken-broccoli.jpg',
    ingredients: [
      { name: '鸡胸肉', amount: 200, unit: 'g', category: 'protein' },
      { name: '西兰花', amount: 260, unit: 'g', category: 'veggie' },
      { name: '杂粮米饭', amount: 150, unit: 'g', category: 'staple' },
      { name: '黑胡椒', amount: 1, unit: '小勺', category: 'seasoning' },
      { name: '生抽', amount: 1, unit: '勺', category: 'seasoning' },
      { name: '橄榄油', amount: 1, unit: '勺', category: 'seasoning' },
      { name: '大蒜', amount: 2, unit: '瓣', category: 'seasoning' }
    ],
    steps: [
      '鸡胸肉顺纹切薄片，加生抽、黑胡椒和半勺淀粉抓匀静置 5 分钟。',
      '西兰花掰小朵，开水焯烫 2 分钟捞出沥干。',
      '平底锅喷少许橄榄油，中火每面煎鸡胸肉 2 分钟至微焦锁汁。',
      '利用底油下蒜末和西兰花快炒 1 分钟，撒少许海盐出锅装盘。'
    ],
    createdAt: '2026-12-20T10:10:00Z'
  },
  {
    id: 'r-shrimp-cabbage',
    title: '蒜蓉粉丝娃娃菜蒸大虾',
    subtitle: '零油烟空气炸锅/蒸锅通用 · 鲜甜清淡',
    source: '内置精选 · 大睡食堂',
    servings: 2,
    cookMinutes: 18,
    calories: 360,
    proteinGrams: 36,
    veggieGrams: 350,
    sleepScore: 5,
    sleepTip: '海虾高蛋白且富含镁元素，搭配大份娃娃菜轻松达成每日“大菜指标”，清爽不腻。',
    tags: ['大睡友好', '大菜达标', '薄肌高蛋白', '20分钟快手'],
    accentColor: '#2A7FA5',
    emoji: '🦐',
    image: '/assets/dish-shrimp.jpg',
    ingredients: [
      { name: '鲜虾仁', amount: 250, unit: 'g', category: 'protein' },
      { name: '娃娃菜', amount: 350, unit: 'g', category: 'veggie' },
      { name: '龙口粉丝', amount: 50, unit: 'g', category: 'staple' },
      { name: '大蒜', amount: 5, unit: '瓣', category: 'seasoning' },
      { name: '生抽', amount: 2, unit: '勺', category: 'seasoning' },
      { name: '蚝油', amount: 1, unit: '勺', category: 'seasoning' }
    ],
    steps: [
      '粉丝温水泡软 8 分钟铺在深盘底部，娃娃菜切长条码在粉丝上。',
      '鲜虾仁开背去虾线，整齐铺在娃娃菜上。',
      '蒜末加少许热油激香，拌入生抽、蚝油和 2 勺清水淋在食材表面。',
      '水开后大火蒸 8 分钟，出锅撒葱花即可开吃。'
    ],
    createdAt: '2026-12-20T10:15:00Z'
  },
  {
    id: 'r-egg-lettuce-wrap',
    title: '快手时蔬鸡蛋豆腐焖锅',
    subtitle: '冰箱清库存万能公式 · 10元搞定',
    source: '内置精选 · 省钱过日子',
    servings: 2,
    cookMinutes: 15,
    calories: 340,
    proteinGrams: 26,
    veggieGrams: 400,
    sleepScore: 5,
    sleepTip: '几乎零负担的高纤维蔬菜锅，帮你在下班最累时也能 15 分钟吃上热乎健康饭。',
    tags: ['省钱防浪费', '大菜达标', '大睡友好', '15分钟快手'],
    accentColor: '#3F7D58',
    emoji: '🥬',
    image: '/assets/dish-veggie-pot.jpg',
    ingredients: [
      { name: '大白菜', amount: 300, unit: 'g', category: 'veggie' },
      { name: '金针菇', amount: 100, unit: 'g', category: 'veggie' },
      { name: '老豆腐', amount: 250, unit: 'g', category: 'staple' },
      { name: '鸡蛋', amount: 2, unit: '个', category: 'protein' },
      { name: '生抽', amount: 2, unit: '勺', category: 'seasoning' },
      { name: '蚝油', amount: 1, unit: '勺', category: 'seasoning' }
    ],
    steps: [
      '老豆腐切块煎至两面微黄（约 3 分钟），鸡蛋煎成荷包蛋盛出切块。',
      '大白菜帮和叶分开切块，金针菇洗净。',
      '锅底铺白菜帮、豆腐、金针菇和鸡蛋，淋入调好的生抽蚝油碗汁与半碗水。',
      '盖盖中小火焖 6 分钟，最后放白菜叶再焖 2 分钟即可。'
    ],
    createdAt: '2026-12-20T10:20:00Z'
  },
  {
    id: 'r-beef-radish',
    title: '白萝卜清炖牛腩（周末备餐一锅三顿）',
    subtitle: '高压锅解放双手 · 下周直接热着吃',
    source: '内置精选 · 周末备餐',
    servings: 4,
    cookMinutes: 35,
    calories: 460,
    proteinGrams: 42,
    veggieGrams: 300,
    sleepScore: 4,
    sleepTip: '蛋白质充足且温补，建议晚餐少喝浮油、多吃萝卜与瘦肉，并在睡前 3 小时吃完。',
    tags: ['薄肌高蛋白', '省钱防浪费', '大菜达标'],
    accentColor: '#A94F35',
    emoji: '🍲',
    image: '/assets/dish-beef-radish.jpg',
    ingredients: [
      { name: '牛腩', amount: 500, unit: 'g', category: 'protein' },
      { name: '白萝卜', amount: 600, unit: 'g', category: 'veggie' },
      { name: '胡萝卜', amount: 150, unit: 'g', category: 'veggie' },
      { name: '生姜', amount: 20, unit: 'g', category: 'seasoning' },
      { name: '大葱', amount: 1, unit: '根', category: 'seasoning' },
      { name: '八角', amount: 1, unit: '颗', category: 'seasoning' },
      { name: '盐', amount: 1.5, unit: '小勺', category: 'seasoning' }
    ],
    steps: [
      '牛腩切块冷水下锅加料酒姜片焯水 4 分钟，捞出温水洗净。',
      '高压锅放入牛腩、葱姜、八角和没过食材的开水，上汽压 20 分钟。',
      '泄压后倒入滚刀切好的白萝卜和胡萝卜块，加盐再压 6 分钟。',
      '盛出一顿趁热吃，其余分盒冷藏，工作日下班加热 3 分钟配青菜即成晚饭。'
    ],
    createdAt: '2026-12-20T10:25:00Z'
  },
  {
    id: 'r-airfryer-salmon',
    title: '空气炸锅味噌三文鱼配烤芦笋',
    subtitle: '助眠 Omega-3 满满 · 全程不碰炒锅',
    source: '内置精选 · 大睡食堂',
    servings: 1,
    cookMinutes: 14,
    calories: 430,
    proteinGrams: 38,
    veggieGrams: 220,
    sleepScore: 5,
    sleepTip: '三文鱼富含 Omega-3 与维生素 D，有助褪黑素分泌；用空气炸锅 12 分钟搞定，完全不累人。',
    tags: ['大睡友好', '空气炸锅', '薄肌高蛋白', '15分钟快手'],
    accentColor: '#D95D39',
    emoji: '🍣',
    image: '/assets/dish-salmon.jpg',
    ingredients: [
      { name: '三文鱼排', amount: 180, unit: 'g', category: 'protein' },
      { name: '芦笋', amount: 220, unit: 'g', category: 'veggie' },
      { name: '柠檬', amount: 0.5, unit: '个', category: 'dairy' },
      { name: '黑胡椒', amount: 0.5, unit: '小勺', category: 'seasoning' },
      { name: '橄榄油', amount: 0.5, unit: '勺', category: 'seasoning' }
    ],
    steps: [
      '三文鱼厨房纸吸干，涂抹少许橄榄油、盐和黑胡椒，挤几滴柠檬汁。',
      '芦笋切去老根，喷少许橄榄油拌匀。',
      '空气炸锅 185℃ 先烤三文鱼 6 分钟，再放入芦笋一起续烤 6 分钟。',
      '出锅再挤一点新鲜柠檬汁解腻即可开动。'
    ],
    createdAt: '2026-12-20T10:30:00Z'
  },
  {
    id: 'r-millet-pumpkin-egg',
    title: '小米南瓜温润粥配凉拌木耳鸡蛋',
    subtitle: '加班晚归救急餐 · 睡前 2 小时也能安心吃',
    source: '内置精选 · 助眠救急',
    servings: 2,
    cookMinutes: 20,
    calories: 310,
    proteinGrams: 22,
    veggieGrams: 240,
    sleepScore: 5,
    sleepTip: '小米本身色氨酸含量居谷物前列，搭配水煮蛋与低脂木耳，专治 20 点后才下班又不想饿着睡的夜晚。',
    tags: ['大睡友好', '省钱防浪费', '20分钟快手'],
    accentColor: '#3B4D80',
    emoji: '🥣',
    image: '/assets/dish-congee.jpg',
    ingredients: [
      { name: '小米', amount: 80, unit: 'g', category: 'staple' },
      { name: '贝贝南瓜', amount: 250, unit: 'g', category: 'veggie' },
      { name: '鸡蛋', amount: 2, unit: '个', category: 'protein' },
      { name: '干黑木耳', amount: 20, unit: 'g', category: 'veggie' },
      { name: '黄瓜', amount: 1, unit: '根', category: 'veggie' },
      { name: '米醋', amount: 1, unit: '勺', category: 'seasoning' },
      { name: '生抽', amount: 1, unit: '勺', category: 'seasoning' }
    ],
    steps: [
      '小米淘洗干净，南瓜切小丁，一同下锅加 800ml 清水中小火煮 18 分钟至浓稠。',
      '同时煮鸡蛋 8 分钟，泡发好的木耳焯水 2 分钟过凉。',
      '黄瓜拍碎，与木耳拌入少许米醋、生抽和香油做成爽口小菜。',
      '鸡蛋剥壳切半，一碗热粥配清爽小菜，吃完 2 小时即可舒舒服服入睡。'
    ],
    createdAt: '2026-12-20T10:35:00Z'
  }
];
