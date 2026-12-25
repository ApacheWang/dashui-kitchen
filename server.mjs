import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns/promises';
import net from 'node:net';

import { computeCircadianPlan } from './public/js/rhythm.js';
import { runLocalFoodAgent, DELIVERY_PLATFORMS } from './public/js/delivery-agent.js';
import { INITIAL_RECIPES } from './public/js/data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const AGENT_SCHEMA_PATH = path.join(__dirname, 'agent-skills', 'dashui-agent.json');

const PORT = Number(process.env.PORT || 3780);
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req, maxBytes = 10 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Request body too large'), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error('无效的链接格式'), { status: 400 });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('仅支持 http/https 链接'), { status: 400 });
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw Object.assign(new Error('不允许访问本地或内网地址'), { status: 403 });
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw Object.assign(new Error('不允许访问内网 IP'), { status: 403 });
    }
  } else {
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
      throw Object.assign(new Error('目标域名解析失败或指向受限地址'), { status: 403 });
    }
  }
  return parsed.toString();
}

function extractReadableTextFromHtml(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : '';

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i);
  const description = descMatch ? decodeEntities(descMatch[1]).trim() : '';

  const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i);
  const ogTitle = ogTitleMatch ? decodeEntities(ogTitleMatch[1]).trim() : '';

  const ldJsonBlocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1].trim())
    .slice(0, 3);

  const cleanedBody = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(cleanedBody)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12000);

  return {
    title: ogTitle || title,
    description,
    ldJson: ldJsonBlocks.join('\n').slice(0, 4000),
    text,
  };
}

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

async function handleFetchUrl(req, res) {
  const raw = await readBody(req, 64 * 1024);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: '请求 JSON 格式错误' });
  }
  const safeUrl = await assertSafePublicUrl(String(payload.url || '').trim());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(safeUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    const contentType = response.headers.get('content-type') || '';
    const html = (await response.text()).slice(0, 500_000);
    if (!response.ok) {
      return sendJson(res, 502, { error: `目标页面返回 HTTP ${response.status}，建议直接复制原文或截图导入` });
    }
    const extracted = contentType.includes('json')
      ? { title: '', description: '', ldJson: '', text: html.slice(0, 10000) }
      : extractReadableTextFromHtml(html);

    return sendJson(res, 200, {
      url: response.url || safeUrl,
      ...extracted,
    });
  } catch (err) {
    return sendJson(res, 502, {
      error: `抓取链接受限（${err.name === 'AbortError' ? '超时' : '目标站点防爬或网络不可达'}），建议直接复制文案或上传截图导入`,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function handleAiProxy(req, res) {
  const raw = await readBody(req, 12 * 1024 * 1024);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: '请求 JSON 格式错误' });
  }

  const baseUrl = String(payload.baseUrl || process.env.DEFAULT_AI_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(payload.apiKey || process.env.DEFAULT_AI_API_KEY || '').trim();
  const model = String(payload.model || process.env.DEFAULT_AI_MODEL || '').trim();
  const messages = Array.isArray(payload.messages) ? payload.messages : null;

  if (!baseUrl || !model || !messages) {
    return sendJson(res, 400, { error: '缺少模型接口配置（baseUrl / model / messages）' });
  }

  // Allow localhost Ollama or public API endpoints
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(endpoint);
    if (parsedEndpoint.protocol !== 'http:' && parsedEndpoint.protocol !== 'https:') {
      throw new Error('bad protocol');
    }
  } catch {
    return sendJson(res, 400, { error: '模型 API Base URL 格式无效' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const upstream = await fetch(parsedEndpoint.toString(), {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: typeof payload.temperature === 'number' ? payload.temperature : 0.4,
      }),
    });

    const text = await upstream.text();
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(text);
  } catch (err) {
    return sendJson(res, 502, {
      error: `模型接口调用失败：${err.name === 'AbortError' ? '响应超时' : err.message}`,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  try {
    const stat = await fs.stat(resolved);
    const filePath = stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
    const ext = path.extname(filePath).toLowerCase();
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(content);
  } catch {
    const fallback = path.join(PUBLIC_DIR, 'index.html');
    const content = await fs.readFile(fallback);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(content);
  }
}

async function handleAgentDecide(req, res) {
  const raw = await readBody(req, 64 * 1024);
  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJson(res, 400, { error: '请求 JSON 格式错误' });
  }
  const bedtime = String(payload.bedtime || '23:00');
  const dinnerGapHours = Number(payload.dinnerGapHours || 3);
  const mode = String(payload.mode || 'auto');
  const budget = Number(payload.budget || 35);
  const userNote = String(payload.note || '');
  const settings = {
    bedtime,
    dinnerGapHours,
    waterGoalMl: Number(payload.waterGoalMl || 2000),
    veggieGoalG: Number(payload.veggieGoalG || 400),
    proteinGoalG: Number(payload.proteinGoalG || 70),
  };
  const todayStats = {
    waterMl: Math.max(0, settings.waterGoalMl - Number(payload.waterGap ?? 1000)),
    veggieG: Math.max(0, settings.veggieGoalG - Number(payload.veggieGap ?? 250)),
    proteinG: Math.max(0, settings.proteinGoalG - Number(payload.proteinGap ?? 35)),
  };

  const rhythm = computeCircadianPlan(bedtime, dinnerGapHours);
  const decision = runLocalFoodAgent({
    mode,
    budget,
    userNote,
    rhythm,
    todayStats,
    recipes: INITIAL_RECIPES,
    settings,
  });

  const enrichedTakeouts = decision.topTakeouts.map((item) => ({
    ...item,
    links: DELIVERY_PLATFORMS.map((p) => ({
      platform: p.name,
      scheme: p.scheme(item.searchKeyword),
      webUrl: p.webUrl(item.searchKeyword),
    })),
  }));

  return sendJson(res, 200, {
    ok: true,
    philosophy: '电脑端 Agent 负责 Coding，手机端 Agent 负责更好的生活（饮食、喝水、睡眠、节律）',
    rhythm: {
      bedtime: rhythm.bedtime,
      phase: rhythm.phase,
      headline: rhythm.headline,
      dinnerCutoff: rhythm.milestones[2]?.time,
      caffeineCutoff: rhythm.milestones[0]?.time,
    },
    channel: decision.channel,
    diagnosis: decision.diagnosis,
    gaps: decision.gaps,
    takeoutOptions: enrichedTakeouts,
    cookOptions: decision.topRecipes.map((r) => ({
      id: r.id,
      title: r.title,
      cookMinutes: r.cookMinutes,
      sleepScore: r.sleepScore,
      veggieGrams: r.veggieGrams,
      proteinGrams: r.proteinGrams,
      sleepTip: r.sleepTip,
    })),
    avoidList: decision.avoidList,
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        name: 'dashui-kitchen',
        mission: 'Desktop agents code; mobile agents extend your healthspan.',
        serverAiConfigured: Boolean(process.env.DEFAULT_AI_BASE_URL && process.env.DEFAULT_AI_MODEL),
      });
    }
    if (req.method === 'GET' && pathname === '/api/agent/schema') {
      const schemaText = await fs.readFile(AGENT_SCHEMA_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(schemaText);
    }
    if (req.method === 'POST' && pathname === '/api/agent/decide') {
      return await handleAgentDecide(req, res);
    }
    if (req.method === 'POST' && pathname === '/api/fetch-url') {
      return await handleFetchUrl(req, res);
    }
    if (req.method === 'POST' && pathname === '/api/ai-proxy') {
      return await handleAiProxy(req, res);
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      return await serveStatic(req, res, pathname);
    }
    res.writeHead(405);
    res.end('Method Not Allowed');
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || 'Server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n🌙 大睡食堂 (DaShui Kitchen) 已启动`);
  console.log(`   本地访问: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`   Slogan:   AI 负责卷，你负责吃好睡大觉\n`);
});
