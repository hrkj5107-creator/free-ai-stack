# 免费 AI 算力 + 云电脑 + 节点环境（不绑卡版）

目标：只用各平台官方 Free 计划。**不绑卡、不开试用、不升级。** 任何页面要求填信用卡就停下，换下一项。
边界：一个账号用自己的额度；不用多账号刷额度、不用保活脚本绕过闲置断开、不把免费层转售成付费服务。超额的正确结果是报错/停机，而不是产生账单。

## 组合架构

| 层 | 平台 | 免费额度（2026-12 核对） | 用途 | 注意 |
|---|---|---|---|---|
| AI API 主力 | Google AI Studio / Gemini API Free | 无卡；Flash-Lite 约 500 次/天量级（以账号 Rate Limit 页为准） | 聊天、翻译、客服原型 | 免费层内容可能被用于改进产品，别喂客户隐私/商业机密 |
| AI API 备用 | Groq Free（可选）/ Cloudflare Workers AI | Groq 无卡、约 100 次/天；Workers AI 免费每日 Neurons 额度随 Workers Free | Gemini 超额时兜底 | Groq 注册可能被地区/IP 风控拦截（2026-12-25 实测 signup_blocked），被拦就跳过，用 Workers AI 兜底，到越南后可再试一次 |
| GPU 训练/推理 | Kaggle Notebooks | 约 30 GPU 小时/周、双 T4 16GB、单次最长 12 小时；需手机验证、无卡 | 微调、批量推理、跑开源模型 | 不是常驻服务器；每轮存 checkpoint |
| GPU 临时 | Google Colab Free | 无卡；T4 不保证、限额不公开、最长约 12 小时 | 快速实验 | 闲置会断，别跑无人值守长任务 |
| GPU 演示 | Hugging Face ZeroGPU | 免费账号约 5 分钟/天 | Gradio 模型 Demo | 只适合演示，不适合训练/生产 |
| 云电脑/开发机 | GitHub Codespaces（个人 Free） | 120 core-hours/月 + 15 GB-month；2 核机约 60 小时/月 | Node/Python 开发、跑脚本、临时服务 | 选 2 核；用完删 codespace，停机也占存储额度；无付款方式时超额停机不扣费 |
| 节点/API 部署 | Cloudflare Workers Free | 无卡；10万请求/天、10ms CPU/请求、128MB | 公网 API 网关、Webhook、轻逻辑 | 重计算放 Kaggle/Codespaces，Worker 只转发 |
| 前端部署 | Cloudflare Pages Free | 无卡；静态流量不限、500 次构建/月 | 演示页、落地页 | 动态函数与 Workers 共用每日请求额度 |
| 数据库/存储 | Supabase Free | 无卡；2 个活跃项目、500MB Postgres、1GB 文件、5GB 出口 | 用户、订单、知识库元数据 | 7 天低活动会暂停；无自动备份，自己定期导出 |
| 代码/资产 | GitHub 个人仓库 + Hugging Face Hub | 私有仓库；模型/数据集托管 | 代码、模型权重、数据集版本 | API key 永不进仓库 |

**明确排除（与“不绑卡”冲突）：** Oracle Cloud Always Free（多数用户注册要信用卡验证）、Modal 免费额度（要绑卡）、AWS/Azure/GCP 新手试用（要绑卡且到期转付费风险）、Render/Railway/Fly 等需要卡或试用额度的方案。

## 开通顺序（每步都是你本人登录/验证，我不能代你接受条款或填密码）

1. **GitHub**（你已有账号）：新建私有仓库 `free-ai-stack`，把本目录推上去。Codespaces 选 **2-core**，确认 Settings → Billing 里没有付款方式、spending limit 为 $0。
2. **Google AI Studio**：用你的 Google 账号登录 aistudio.google.com → Get API key → 创建 key。不要点 Set up billing。把 key 放进 Codespaces Secrets 或本地 `.env`（不要发到聊天里）。
3. **Groq**：console.groq.com 注册 Free → API Keys 建 key，同样存 Secrets。不进 Billing 升级 Developer。
4. **Cloudflare**：dash.cloudflare.com 注册 Free（只用邮箱）→ Workers & Pages。部署本目录 Worker：`npx wrangler login` → `npx wrangler secret put GEMINI_API_KEY` → `npx wrangler deploy`。不绑卡、不开 Workers Paid。
5. **Kaggle**：kaggle.com 注册并完成手机验证 → Create Notebook → Accelerator 选 GPU T4 x2 → 上传 `notebooks/gpu-check.ipynb` 跑通。
6. **Colab**：colab.research.google.com 用同一 Google 账号打开同一 notebook，Runtime 选 T4，作为 Kaggle 额度用完时的替补。
7. **Supabase**：supabase.com 用 GitHub 登录 → New project（Free）→ 记下 URL 与 anon key。service_role key 只放服务器端 Secrets，永不进前端/仓库。
8. **Hugging Face**（可选）：huggingface.co 注册，之后做 Gradio Demo 时再开 ZeroGPU Space。

## 本地/Codespaces 运行

```bash
cp .env.example .env   # 填入 GEMINI_API_KEY（或 GROQ_API_KEY）
npm run check
npm start
curl localhost:8787/health
curl -X POST localhost:8787/chat -H 'content-type: application/json' -d '{"prompt":"用一句话介绍胡志明市"}'
```

`src/server.js` 是零依赖 Node 网关：先 Gemini，超额/失败自动切蚂蚁数科 DTMaaS（Token Plan 积分、会过期先用）、再切 MegaSeek（每天 1 亿 token、北京时间早 8 点重置、10 请求/分钟、速度慢，第三方服务勿发敏感数据），再切 Groq；带本地限流和长度上限，保护免费额度。
`src/worker.js` 是同一网关的 Cloudflare Workers 版，部署后得到公网 `*.workers.dev` 地址。

## gemini-api CLI

Google 官方命令行工具（`google-gemini/gemini-api-cli`，与 Gemini CLI 不是同一个），脚本/agent 直接调 Gemini API 用。安装（钉版本 v0.8.0，安装器的 latest 解析在 2026-12-25 实测会 404）：

```bash
bash scripts/install-gemini-api.sh
gemini-api whoami   # 应读到 Codespaces Secret / 环境变量里的 GEMINI_API_KEY
gemini-api generate -m gemini-4-hydrogen "用一句话介绍胡志明市"
```

免费层注意：必须显式 `-m gemini-4-hydrogen`；默认模型 gemini-4-neon 及 image/video/music 命令需要付费 key，不要开 billing。

## 防扣费清单

- 所有平台都不添加付款方式；看到 “Add payment method / Start trial / Upgrade” 直接关掉。
- GitHub：spending limit 保持 $0；Codespaces 只开 2 核，用完删除（不是只 Stop）。
- Cloudflare：保持 Workers Free；超 10万请求/天会报错到 UTC 零点，不扣费。
- Gemini/Groq：不绑 billing；超限返回 429，不扣费。
- Kaggle/Colab：只用免费加速器；任务分段跑、勤存 checkpoint，断了能续。
- Supabase：只建 1 个项目先用；每周导出一次数据库备份到 GitHub 私有仓库或 Drive。
- 每月 1 号花 5 分钟看一眼各平台 Usage 页，确认仍是 Free。

## 这套组合能干什么 / 不能干什么

能：双语客服原型、翻译/摘要 API、Whisper 转写、开源小模型微调与批量推理、演示站 + 数据库的完整小产品。
不能：24 小时常驻大模型推理、高并发生产流量、把免费额度包装转售。真有客户付费后，再把最先撞墙的那一层升级（通常是 API 或一台小 VPS），其余继续免费。
