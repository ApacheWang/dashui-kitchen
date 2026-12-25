# 🌙 大睡食堂 · DaShui Kitchen

> **AI 时代，身体最重要。**  
> **电脑端 Agent 负责 Coding，手机端 Agent 负责更好的生活——管好你的饮食、喝水与睡眠。**  
> *Desktop Agents code. Mobile Agents extend your healthspan.*

开源、极轻（<100KB PWA）、中立的手机端「吃 · 喝 · 睡」个人健康 Agent 入口：  
大睡晚饭 3 小时红线 · 大水/大菜/薄肌打卡 · 跨美团/淘宝闪购/京东秒送外卖避坑决策 · 小红书/抖音菜谱 AI 整理魔改 · 智能买菜清单 · 3:4 战报海报。

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-D95D39.svg)](./LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/Runtime-Zero_NPM_Deps-3F7D58.svg)](#-10-秒快速启动)
[![PWA Ready](https://img.shields.io/badge/Mobile-PWA_%3C100KB-3B4D80.svg)](#为什么做大睡食堂与-dsh-和巨头-agent-有何不同)

---

## 为什么做「大睡食堂」？（与 DSH 及巨头 Agent 的本质差异）

2026 年，很多人试图把电脑上的 Coding Agent 硬塞进手机（例如 **278MB 内嵌 Ubuntu 的 DSH-Go**），让你在通勤、吃饭、甚至躺进被窝后继续审批代码、继续内卷。

但我们相信一个更本质的分工：
- **电脑端 Agent**（Claude Code / OpenCode / DSH）解决的是 **生产与 Coding**；
- **手机端 Agent** 离人的肉身最近，真正应该解决的是 **更好的生活与生命质量**——帮你管住每天影响寿命、代谢与前额叶判断力的底层四件事：**吃什么（做饭 + 避坑外卖）、喝够水（大水）、睡好觉（大睡红线）、不焦虑（把琐事外包给 AI）**。

| 痛点 | 传统商业食谱 App（如 ReciMe） | 重型极客手机 Agent（如 DSH-Go） | 巨头封闭 Agent（小美/千问/JoyAI） | **🌙 大睡食堂（DaShui Kitchen）** |
| :--- | :--- | :--- | :--- | :--- |
| **核心定位** | 菜谱收藏夹 | 把电脑 Coding/Ubuntu 塞进手机 | 替自家电商/外卖收银台拉单 | **手机端更好的生活 Agent（饮食 · 喝水 · 睡眠）** |
| **安装门槛** | 需下载 100MB+ App | **278MB APK**（PRoot Ubuntu），iOS 需自签 | 需绑各自生态钱包 | **< 100KB 极轻 PWA**，手机浏览器 1 秒即开，支持 Docker 自托管 |
| **收费套路** | 60%～80% 差评在骂试用自动扣费、导出锁会员 | 免费但极客门槛高 | 隐性竞价推荐，只推自家货架 | **AGPL-3.0 开源 · 零广告 · JSON/Markdown 一键带走** |
| **吃睡全闭环** | 只管自己做饭，不想做饭就断链 | 聊天框敲 `/food`，无健康节律感 | 只想让你点高利润外卖 | **做饭 + 买菜 + 跨平台大睡友好外卖一体化**，紧扣睡前 3 小时红线 |
| **中立性** | — | 需开无障碍模拟点击，易触发平台风控 | 各自画地为牢 | **纯用户身体立场**：直达美团/淘宝闪购/京东秒送/盒马 + 防反酸备注 |

---

## ✨ 核心功能

1. **🌙 大睡节律中枢（Circadian Big-Sleep Engine）**
   - 设定目标熄灯时间（如 `23:00`），实时反推 **咖啡因停杯（-6h）→ 最晚开火（-3h45m）→ 晚饭放下筷子（-3h）→ 断电准备大睡（-45m）**。
   - 内置 **「大理论」四件套极简看板**（💧 大水 2000ml / 🥬 大菜 400g / 🥚 薄肌蛋白 70g / 💤 连续大睡打卡），拒绝反人类的繁琐卡路里表。
2. **🤖 手机端中立饮食 Agent 决策舱（做饭 / 外卖 / 买菜三合一）**
   - 一句话输入当前状态（如「加班到8点半很累，预算35，想喝热汤补蛋白」），结合当前离大睡还剩几小时 + 今日蔬菜/蛋白缺口，直接拍板：**快手自己做** 还是 **大睡友好外卖**。
   - 外卖推荐自带 **防坑备注话术**（少油少盐免辣、汤菜分离），一键复制并直达 **美团外卖 / 淘宝闪购(饿了么) / 京东秒送**。
   - 同时暴露标准无头 REST API（`POST /api/agent/decide`、`GET /api/agent/schema`），可直接对接 **iOS 快捷指令、Android Tasker、MCP 或其他 Agent**。
3. **📖 中文短视频/图文菜谱 AI 整理 + 一键魔改**
   - 粘贴小红书/抖音/B站文案或链接、上传菜谱截图、或输入 **冰箱剩菜** 一键生成结构化菜谱。
   - **双模引擎**：不填 API Key 也能用内置离线中文解析与魔改引擎 100% 运行；在设置中填入任意 OpenAI 兼容 API（DeepSeek / 通义千问 / 硅基流动 / Gemini / 本地 Ollama）即解锁多模态读图与自由改写。
   - 支持 **按人数实时换算用量**、**4 种一键魔改**（🌙 大睡清淡版 / 💪 薄肌高蛋白版 / ⚡ 15分钟快手版 / 🌀 空气炸锅版）、**全屏防息屏烹饪模式（自动识别步骤分钟数变倒计时器 + 语音朗读）**。
4. **📅 一周排菜 & 🛒 家里常备自动剔除的买菜清单**
   - 一键排满未来 7 天（大睡轻晚周 / 薄肌蛋白周），自动按分类合并相同食材用量。
   - 自动折叠 **「家里常备调料库（油盐酱醋葱姜蒜大米）」**，买菜不再反复划掉“盐适量”。
   - 一键复制微信格式发给家人/对象，或直达 **盒马 / 小象超市 / 叮咚买菜** 搜索缺口菜。
5. **🎨 病毒级 3:4 高清海报生成器（1080×1440 PNG）**
   - 纯本地 Canvas 实时绘制 **《大睡理论践行日报》** 和 **《一图流极简菜谱卡》**，小红书/朋友圈/睡眠搭子群直接晒图。

---

## 🚀 10 秒体验（原生 Android App + 网页 + Docker 三端同源）

### 方式一：直接安装 Android 原生 App（推荐）
1. 前往本仓库右侧 **[Releases](https://github.com/ApacheWang/dashui-kitchen/releases)** 直接下载 `app-debug.apk`（仅约 **6 MB**，支持 Android 8.0+）。
2. 安装后即可获得：
   - 🔔 **系统级锁屏定时提醒**：每天准点催喝大水、停咖啡因、晚饭 3 小时封筷、断电大睡；
   - 🛵 **原生唤起外卖 App**：一键复制防坑备注并拉起美团外卖 / 淘宝闪购(饿了么) / 京东秒送；
   - 📸 **真实美食实拍图 + 系统原生长图分享**：一键分享 3:4《大睡理论践行日报》和《一图流菜谱卡》到小红书/微信。

### 方式二：本地或手机浏览器一键运行（零数据库）
```bash
git clone https://github.com/ApacheWang/dashui-kitchen.git
cd dashui-kitchen
node server.mjs
```
浏览器打开 `http://localhost:3780` 即可使用（手机连同一 Wi-Fi 用局域网 IP 打开，点「添加到主屏幕」即获得 PWA 体验）。

### 方式三：自行编译 Android / iOS 原生包
```bash
npm install
npx cap sync android
cd android && ./gradlew assembleDebug
```

### 方式四：Docker / NAS 自托管（群晖 / 飞牛 fnOS / 极空间 / VPS）
```bash
docker compose up -d
```
如需给全家人共享免配 Key 的服务端默认模型，可在 `docker-compose.yml` 取消注释 `DEFAULT_AI_BASE_URL`、`DEFAULT_AI_MODEL`、`DEFAULT_AI_API_KEY`。

### 方式三：作为外部 Agent / iOS 快捷指令工具调用
```bash
curl -X POST http://localhost:3780/api/agent/decide \
  -H "Content-Type: application/json" \
  -d '{"bedtime":"23:00","mode":"takeout","budget":35,"note":"加班很累想喝热汤补蛋白"}'
```
工具定义规范见 [`agent-skills/dashui-agent.json`](./agent-skills/dashui-agent.json) 或访问 `GET /api/agent/schema`。

---

## 🗺️ Roadmap

- [x] v1.0：大睡节律中枢 + 手机端饮食/外卖 Agent 决策舱 + 双模 AI 菜谱提取/魔改 + 智能买菜清单 + 3:4 战报海报 + Docker/PWA
- [ ] v1.1：官方 MCP Server 封装（直接供 OpenCode / Claude Desktop / DSH 生态作为轻量饮食工具调用）
- [ ] v1.2：家庭组实时同步（可选轻量 SQLite / Cloudflare D1 后端，老婆排菜老公超市勾单）
- [ ] v1.3：iOS 快捷指令 & 安卓小组件（一键分享小红书/抖音链接直入大睡食堂）

---

## 📜 开源协议

本项目采用 **[GNU AGPL-3.0](./LICENSE)** 协议开源：
- 欢迎个人免费使用、自托管、二次开发和提交 PR；
- 若你修改代码并用于对外提供在线服务，必须遵循 AGPL-3.0 同样公开修改后的源码。
