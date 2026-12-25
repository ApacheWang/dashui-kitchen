export function parseTimeToMinutes(hhmm = '23:00') {
  const [h, m] = String(hhmm).split(':').map((v) => Number(v) || 0);
  return ((h % 24) * 60 + (m % 60) + 1440) % 1440;
}

export function formatMinutesToHHMM(totalMinutes) {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeCircadianPlan(bedtime = '23:00', dinnerGapHours = 3, now = new Date()) {
  const bedMin = parseTimeToMinutes(bedtime);
  const gapMin = Math.round(Number(dinnerGapHours || 3) * 60);

  const caffeineCutoffMin = bedMin - 360; // -6h
  const cookStartMin = bedMin - gapMin - 45; // -3h45m
  const dinnerCutoffMin = bedMin - gapMin; // -3h
  const windDownMin = bedMin - 45; // -45m

  // Calculate relative distance to upcoming bedtime
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowSec = now.getSeconds();

  // Compute remaining minutes to bedtime (treat bedtimes between 00:00 and 04:00 as late-night)
  let minsToBed = bedMin - nowMin;
  if (minsToBed < -180) minsToBed += 1440;
  if (minsToBed > 1260) minsToBed -= 1440;

  const minsToDinnerCutoff = minsToBed - gapMin;
  const minsToWindDown = minsToBed - 45;

  let phase = 'day';
  let headline = '';
  let badge = '';
  let advice = '';

  if (minsToBed <= 0) {
    phase = 'bedtime';
    badge = '已到黄金大睡窗口';
    headline = '立刻停卷，准备断电大睡';
    advice = '把明天的焦虑留给 AI，你现在唯一的高杠杆动作就是躺平入睡。';
  } else if (minsToWindDown <= 0) {
    phase = 'winddown';
    badge = '睡前断电准备期';
    headline = `距目标大睡还有 ${formatCountdown(minsToBed, nowSec)}`;
    advice = '放下手机、调暗灯光，别再刷资讯焦虑了，让大脑开始分泌褪黑素。';
  } else if (minsToDinnerCutoff <= 0) {
    phase = 'fasting';
    badge = '晚餐消化保护期';
    headline = `距大睡还有 ${formatCountdown(minsToBed, nowSec)} · 建议封筷`;
    advice = '距离睡觉不足 3 小时，胃该下班了！若实在饿，只吃小半碗小米粥或温牛奶，别碰重油夜宵。';
  } else if (minsToDinnerCutoff <= 90) {
    phase = 'cook';
    badge = '黄金开饭窗口';
    headline = `距最晚放下筷子还有 ${formatCountdown(minsToDinnerCutoff, nowSec)}`;
    advice = '现在开火做一道 15～20 分钟清淡快手菜刚刚好，吃完刚好留足 3 小时消化再睡。';
  } else {
    phase = 'day';
    badge = '白日大水与能量蓄力期';
    headline = `今晚 ${bedtime} 大睡 · 最晚 ${formatMinutesToHHMM(dinnerCutoffMin)} 吃完晚饭`;
    advice = '白天记得严肃喝大水、吃够优质蛋白，把晚餐提前排好，下班就不纠结。';
  }

  return {
    bedtime,
    phase,
    badge,
    headline,
    advice,
    minsToBed,
    minsToDinnerCutoff,
    milestones: [
      {
        id: 'caffeine',
        time: formatMinutesToHHMM(caffeineCutoffMin),
        label: '咖啡/浓茶停杯',
        detail: '睡前 6 小时停咖啡因',
        passed: minsToBed <= 360,
      },
      {
        id: 'cook',
        time: formatMinutesToHHMM(cookStartMin),
        label: '最晚开火做饭',
        detail: '留出备菜与吃饭时间',
        passed: minsToBed <= gapMin + 45,
      },
      {
        id: 'dinner',
        time: formatMinutesToHHMM(dinnerCutoffMin),
        label: '晚饭放下筷子',
        detail: `与枕头隔开 ${dinnerGapHours} 小时不反酸`,
        passed: minsToBed <= gapMin,
        highlight: true,
      },
      {
        id: 'winddown',
        time: formatMinutesToHHMM(windDownMin),
        label: '放下手机断电',
        detail: '拒绝报复性熬夜',
        passed: minsToBed <= 45,
      },
      {
        id: 'sleep',
        time: bedtime,
        label: '正式进入大睡',
        detail: '睡够 7.5～8 小时重启大脑',
        passed: minsToBed <= 0,
      },
    ],
  };
}

function formatCountdown(minsFloat, currentSec) {
  const totalSec = Math.max(0, Math.round(minsFloat * 60) - currentSec);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}小时${m}分`;
  return `${m}分钟`;
}

export function evaluateSleepScore(recipe) {
  const blob = [
    recipe.title || '',
    ...(recipe.ingredients || []).map((i) => i.name),
    ...(recipe.steps || []),
  ].join(' ');

  let score = 5;
  const risks = [];

  if (/火锅底料|重油|泼油|油炸|肥肉|五花肉|80ml|红油|辣油|烧烤|宵夜/.test(blob)) {
    score -= 2;
    risks.push('油脂偏高，胃排空慢，容易影响深睡或反酸');
  }
  if (/干辣椒|小米辣|豆瓣酱|麻辣|花椒|藤椒|爆辣/.test(blob)) {
    score -= 1;
    risks.push('辛辣刺激神经与胃黏膜，建议晚餐降辣或改到午餐');
  }
  if (/咖啡|浓茶|抹茶|可乐|酒|啤酒|白酒/.test(blob)) {
    score -= 1;
    risks.push('含咖啡因或酒精成分，会打碎夜间深度睡眠结构');
  }
  if ((recipe.cookMinutes || 0) > 45) {
    score -= 0.5;
    risks.push('烹饪时间较长，工作日容易拖晚开饭时间');
  }

  const finalScore = Math.max(1, Math.min(5, Math.round(score)));
  const sleepTip =
    risks.length > 0
      ? `${risks.join('；')}。建议安排在午餐，或点下方「🌙 大睡友好版」一键减油减辣改造。`
      : '食材温和清淡、消化负担低，非常适合作为睡前 3 小时的黄金大睡晚餐。';

  return { sleepScore: finalScore, sleepTip };
}
