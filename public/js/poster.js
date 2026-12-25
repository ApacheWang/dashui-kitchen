import { formatAmount } from './grocery.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 4) {
  const chars = [...String(text || '')];
  let line = '';
  let linesDrawn = 0;
  let curY = y;

  for (let i = 0; i < chars.length; i++) {
    const test = line + chars[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      linesDrawn++;
      if (linesDrawn >= maxLines) {
        ctx.fillText(line.slice(0, -1) + '…', x, curY);
        return curY + lineHeight;
      }
      ctx.fillText(line, x, curY);
      line = chars[i];
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

export function renderDailyReportPoster(canvas, { state, rhythm, todayStats, streak, todayDinner }) {
  const W = 1080;
  const H = 1440;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Deep calm twilight gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1B2133');
  bg.addColorStop(0.55, '#252B3F');
  bg.addColorStop(1, '#1A1E2B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Warm ambient moon glow
  const glow = ctx.createRadialGradient(880, 190, 20, 880, 190, 360);
  glow.addColorStop(0, 'rgba(244, 201, 122, 0.25)');
  glow.addColorStop(1, 'rgba(244, 201, 122, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative terracotta glow bottom-left
  const glow2 = ctx.createRadialGradient(160, 1280, 20, 160, 1280, 380);
  glow2.addColorStop(0, 'rgba(217, 93, 57, 0.22)');
  glow2.addColorStop(1, 'rgba(217, 93, 57, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  const fontSans = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

  // Top Pill Badge
  roundRect(ctx, 72, 74, 340, 56, 28);
  ctx.fillStyle = 'rgba(244, 201, 122, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 201, 122, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F4C97A';
  ctx.font = `600 26px ${fontSans}`;
  ctx.fillText('🌙  大睡理论 · 践行日报', 102, 111);

  // Date top right
  const nowStr = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  ctx.fillStyle = 'rgba(237, 231, 223, 0.65)';
  ctx.font = `500 26px ${fontSans}`;
  ctx.textAlign = 'right';
  ctx.fillText(nowStr, W - 72, 112);
  ctx.textAlign = 'left';

  // Hero Headline
  ctx.fillStyle = '#FAF6F0';
  ctx.font = `800 68px ${fontSans}`;
  ctx.fillText('AI 负责卷，', 72, 235);
  ctx.fillStyle = '#F4C97A';
  ctx.fillText('我负责吃好睡大觉。', 72, 325);

  ctx.fillStyle = 'rgba(237, 231, 223, 0.78)';
  ctx.font = `400 28px ${fontSans}`;
  ctx.fillText(`@${state.settings.nickname || '大睡理论践行者'} · 电脑 Agent 负责 Coding，手机 Agent 负责更好的生活`, 72, 385);

  // Main Cream Card
  roundRect(ctx, 72, 438, W - 144, 710, 38);
  ctx.fillStyle = '#FAF6F0';
  ctx.fill();

  // Score calculation
  const waterPct = Math.min(100, Math.round((todayStats.waterMl / (state.settings.waterGoalMl || 2000)) * 100));
  const veggiePct = Math.min(100, Math.round((todayStats.veggieG / (state.settings.veggieGoalG || 400)) * 100));
  const proteinPct = Math.min(100, Math.round((todayStats.proteinG / (state.settings.proteinGoalG || 70)) * 100));
  const sleepDone = todayStats.sleepReady || todayStats.dinnerDone;
  const totalScore = Math.round(waterPct * 0.25 + veggiePct * 0.25 + proteinPct * 0.25 + (sleepDone ? 25 : 15));

  // Card header
  ctx.fillStyle = '#241D18';
  ctx.font = `700 34px ${fontSans}`;
  ctx.fillText('今日「大理论」四件套体检', 120, 508);

  // Verdict stamp
  roundRect(ctx, W - 310, 470, 190, 54, 27);
  ctx.fillStyle = totalScore >= 80 ? '#3F7D58' : '#D95D39';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 26px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.fillText(`状态分 ${totalScore}`, W - 215, 506);
  ctx.textAlign = 'left';

  // 4 metric bars
  const metrics = [
    {
      icon: '🔥',
      label: '今日热量',
      value: `${todayStats.caloriesKcal || 0} / ${state.settings.calorieGoalKcal || 1800} kcal`,
      pct: Math.min(100, Math.round(((todayStats.caloriesKcal || 0) / (state.settings.calorieGoalKcal || 1800)) * 100)),
      color: '#D95D39',
    },
    {
      icon: '💧',
      label: '大水理论',
      value: `${todayStats.waterMl} / ${state.settings.waterGoalMl} ml`,
      pct: waterPct,
      color: '#2A7FA5',
    },
    {
      icon: '🥬',
      label: '大菜理论',
      value: `${todayStats.veggieG} / ${state.settings.veggieGoalG} g`,
      pct: veggiePct,
      color: '#3F7D58',
    },
    {
      icon: '🥚',
      label: '薄肌蛋白',
      value: `${todayStats.proteinG} / ${state.settings.proteinGoalG} g`,
      pct: proteinPct,
      color: '#C68B2C',
    },
  ];

  let rowY = 576;
  for (const m of metrics) {
    ctx.fillStyle = '#241D18';
    ctx.font = `700 28px ${fontSans}`;
    ctx.fillText(`${m.icon} ${m.label}`, 120, rowY);

    ctx.fillStyle = '#6E6259';
    ctx.font = `600 26px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.fillText(m.value, W - 120, rowY);
    ctx.textAlign = 'left';

    // Track
    roundRect(ctx, 120, rowY + 18, W - 240, 18, 9);
    ctx.fillStyle = '#EAE2D7';
    ctx.fill();

    // Fill
    const fillW = Math.max(24, Math.round(((W - 240) * Math.max(6, m.pct)) / 100));
    roundRect(ctx, 120, rowY + 18, fillW, 18, 9);
    ctx.fillStyle = m.color;
    ctx.fill();

    rowY += 94;
  }

  // Dinner box inside cream card
  roundRect(ctx, 118, 958, W - 236, 152, 24);
  ctx.fillStyle = '#F2EBE0';
  ctx.fill();

  ctx.fillStyle = '#D95D39';
  ctx.font = `700 24px ${fontSans}`;
  ctx.fillText(`今晚食堂安排 · 建议 ${rhythm.milestones[2]?.time || '20:00'} 前放下筷子`, 150, 1004);

  ctx.fillStyle = '#241D18';
  ctx.font = `700 34px ${fontSans}`;
  const dinnerTitle = todayDinner ? `${todayDinner.emoji || '🍲'} ${todayDinner.title}` : '🥗 清淡助眠轻食 / 大睡友好外卖';
  ctx.fillText(dinnerTitle.slice(0, 22), 150, 1058);

  ctx.fillStyle = '#6E6259';
  ctx.font = `400 23px ${fontSans}`;
  const verdict =
    totalScore >= 85
      ? '评级：满电人类 · 已留好强健体魄，坐等下一代前沿模型 ⚡'
      : '评级：稳步养生中 · 少刷焦虑快讯，今晚一定 23 点前关灯 🌙';
  ctx.fillText(verdict, 150, 1094);

  // Footer
  ctx.fillStyle = '#F4C97A';
  ctx.font = `700 32px ${fontSans}`;
  ctx.fillText('大睡食堂 · DaShui Kitchen', 72, 1255);

  ctx.fillStyle = 'rgba(237, 231, 223, 0.72)';
  ctx.font = `400 24px ${fontSans}`;
  ctx.fillText('开源中文 AI 食谱 × 买菜清单 × 手机端饮食外卖 Agent', 72, 1300);
  ctx.fillText('100% 开源免费 · 零广告 · 数据完全归自己所有 · GitHub / PWA', 72, 1340);

  // Right corner decorative badge
  roundRect(ctx, W - 260, 1230, 188, 108, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,201,122,0.35)';
  ctx.stroke();
  ctx.fillStyle = '#FAF6F0';
  ctx.font = `700 26px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.fillText('OPEN SOURCE', W - 166, 1276);
  ctx.fillStyle = '#F4C97A';
  ctx.font = `600 22px ${fontSans}`;
  ctx.fillText('AGPL-3.0', W - 166, 1314);
  ctx.textAlign = 'left';
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

export async function renderRecipeCardPoster(canvas, recipe) {
  const W = 1080;
  const H = 1440;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const fontSans = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';

  ctx.fillStyle = '#FAF6F0';
  ctx.fillRect(0, 0, W, H);

  // Top Real Food Photo Hero Band
  const heroX = 56, heroY = 56, heroW = W - 112, heroH = 380;
  ctx.save();
  roundRect(ctx, heroX, heroY, heroW, heroH, 34);
  ctx.clip();

  const img = await loadImage(recipe.image);
  if (img) {
    drawCoverImage(ctx, img, heroX, heroY, heroW, heroH);
    const scrim = ctx.createLinearGradient(0, heroY, 0, heroY + heroH);
    scrim.addColorStop(0, 'rgba(20, 24, 36, 0.35)');
    scrim.addColorStop(0.45, 'rgba(20, 24, 36, 0.14)');
    scrim.addColorStop(1, 'rgba(20, 24, 36, 0.88)');
    ctx.fillStyle = scrim;
    ctx.fillRect(heroX, heroY, heroW, heroH);
  } else {
    const grad = ctx.createLinearGradient(heroX, heroY, heroX + heroW, heroY + heroH);
    grad.addColorStop(0, '#23293A');
    grad.addColorStop(1, '#363E56');
    ctx.fillStyle = grad;
    ctx.fillRect(heroX, heroY, heroW, heroH);
  }
  ctx.restore();

  // Frosted pill badge top-left
  roundRect(ctx, 88, 88, 430, 48, 24);
  ctx.fillStyle = 'rgba(24, 29, 44, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#F4C97A';
  ctx.font = `700 23px ${fontSans}`;
  ctx.fillText(`🌙 大睡友好 ${'★'.repeat(recipe.sleepScore || 4)}${'☆'.repeat(5 - (recipe.sleepScore || 4))}  ·  大睡食堂`, 112, 120);

  // Title over bottom scrim
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 50px ${fontSans}`;
  ctx.fillText(`${recipe.title}`.slice(0, 17), 92, 346);

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `500 25px ${fontSans}`;
  ctx.fillText(
    `${recipe.servings}人份 · ${recipe.cookMinutes}分钟 · 蔬菜 ${recipe.veggieGrams || 0}g · 蛋白 ${recipe.proteinGrams || 0}g · 约 ${recipe.calories || 360}kcal`,
    92,
    402
  );

  // Ingredients card
  roundRect(ctx, 56, 464, W - 112, 300, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(36,29,24,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#D95D39';
  ctx.font = `700 28px ${fontSans}`;
  ctx.fillText('🥬 准备食材（照单买就行）', 92, 518);

  const ings = (recipe.ingredients || []).slice(0, 8);
  ings.forEach((ing, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const ix = 92 + col * 460;
    const iy = 574 + row * 46;

    ctx.fillStyle = '#241D18';
    ctx.font = `600 25px ${fontSans}`;
    ctx.fillText(`· ${ing.name}`, ix, iy);

    ctx.fillStyle = '#6E6259';
    ctx.font = `500 23px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.fillText(formatAmount(ing.amount, ing.unit), ix + 412, iy);
    ctx.textAlign = 'left';
  });

  // Steps card
  roundRect(ctx, 56, 790, W - 112, 468, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(36,29,24,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#3B4D80';
  ctx.font = `700 28px ${fontSans}`;
  ctx.fillText('🍳 极简步骤（不翻视频直接做）', 92, 846);

  let sy = 902;
  (recipe.steps || []).slice(0, 5).forEach((step, idx) => {
    if (sy > 1215) return;
    roundRect(ctx, 92, sy - 27, 34, 34, 17);
    ctx.fillStyle = '#D95D39';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 21px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), 109, sy - 3);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#241D18';
    ctx.font = `500 24px ${fontSans}`;
    sy = drawWrappedText(ctx, step, 142, sy, W - 246, 35, 2) + 18;
  });

  // Sleep tip footer
  roundRect(ctx, 56, 1284, W - 112, 106, 24);
  ctx.fillStyle = '#F2EBE0';
  ctx.fill();

  ctx.fillStyle = '#3F7D58';
  ctx.font = `700 23px ${fontSans}`;
  ctx.fillText('🌙 电脑 Agent 负责 Coding，手机 Agent 负责更好的生活 · 大睡食堂开源', 92, 1326);

  ctx.fillStyle = '#53473F';
  ctx.font = `500 22px ${fontSans}`;
  drawWrappedText(ctx, recipe.sleepTip || '晚饭尽量在睡前 3 小时吃完，吃完早点睡大觉！', 92, 1362, W - 184, 30, 1);
}

export function downloadCanvasPng(canvas, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
