// catalog-builder 配置：平台端点映射 + 采集策略
// 端点来源：server/src/providers/index.ts（保持与其同步）

import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../..');
export const DB_PATH = path.join(REPO_ROOT, 'server', 'data', 'freeapi.db');
export const ENV_PATH = path.join(REPO_ROOT, '.env');

// style: openai = GET {base}/models, Bearer
// style: google  = GET {base}/models?key=
// style: cloudflare = GET accounts/{id}/ai/v1/models（key 为 account:token）
// autoAdd: 发现的新模型是否自动进目录（免费层原生平台 = true；
//          混合付费平台用 filter 限定，如 :free 后缀）
// 审计结论（2026-09-03）：/models 不区分免费/付费的平台必须用 filter 收紧——
// huggingface 全量是付费路由（autoAdd: false，只保留官方目录行）；
// zhipu 只收 flash/free 系；opencode 只收 -free 后缀（其 Claude 系列为付费）。
export const PROVIDERS = {
  google:      { base: 'https://generativelanguage.googleapis.com/v1beta', style: 'google', autoAdd: true },
  groq:        { base: 'https://api.groq.com/openai/v1', style: 'openai', autoAdd: true },
  cerebras:    { base: 'https://api.cerebras.ai/v1', style: 'openai', autoAdd: true },
  mistral:     { base: 'https://api.mistral.ai/v1', style: 'openai', autoAdd: true },
  openrouter:  { base: 'https://openrouter.ai/api/v1', style: 'openai', autoAdd: true, filter: (id) => id.endsWith(':free') },
  github:      { base: 'https://models.github.ai/inference', style: 'openai', autoAdd: true },
  nvidia:      { base: 'https://integrate.api.nvidia.com/v1', style: 'openai', autoAdd: true },
  huggingface: { base: 'https://router.huggingface.co/v1', style: 'openai', autoAdd: false },
  ollama:      { base: 'https://ollama.com/v1', style: 'openai', autoAdd: true },
  kilo:        { base: 'https://api.kilo.ai/api/gateway/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  llm7:        { base: 'https://api.llm7.io/v1', style: 'openai', autoAdd: true },
  opencode:    { base: 'https://opencode.ai/zen/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  ovh:         { base: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', style: 'openai', autoAdd: true },
  agnes:       { base: 'https://apihub.agnes-ai.com/v1', style: 'openai', autoAdd: true },
  reka:        { base: 'https://api.reka.ai/v1', style: 'openai', autoAdd: false },
  siliconflow: { base: 'https://api.siliconflow.com/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  routeway:    { base: 'https://api.routeway.ai/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  bazaarlink:  { base: 'https://bazaarlink.ai/api/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  ainative:    { base: 'https://api.ainative.studio/api/v1', style: 'openai', autoAdd: true },
  aionlabs:    { base: 'https://api.aionlabs.ai/v1', style: 'openai', autoAdd: false },
  requesty:    { base: 'https://router.requesty.ai/v1', style: 'openai', autoAdd: false },
  bynara:      { base: 'https://router.bynara.id/v1', style: 'openai', autoAdd: false },
  sealion:     { base: 'https://api.sea-lion.ai/v1', style: 'openai', autoAdd: false },
  orcarouter:  { base: 'https://api.orcarouter.ai/v1', style: 'openai', autoAdd: false },
  unorouter:   { base: 'https://api.unorouter.com/v1', style: 'openai', autoAdd: false },
  xkiro:       { base: 'https://api.xkiro.com/v1', style: 'openai', autoAdd: false },
  // 智谱 2026-09-03 实测（零余额试金石）：glm-4.5-flash 仍免费但已从 /models 消失，
  // glm-5.3-flash 是付费——/models 列表既不标价也不全，禁止自动收录、禁止据其删行
  zhipu:       { base: 'https://open.bigmodel.cn/api/paas/v4', style: 'openai', autoAdd: false, trustListing: false },
  cohere:      { base: 'https://api.cohere.ai/compatibility/v1', style: 'openai', autoAdd: true },
  cloudflare:  { style: 'cloudflare', autoAdd: true },
  aihorde:     { base: 'https://aihorde.net/api/v2', style: 'aihorde', autoAdd: false, trustListing: false },
  sensenova:   { base: 'https://token.sensenova.cn/v1', style: 'openai', autoAdd: true },
  qiniu:       { base: 'https://api.qnaigc.com/v1', style: 'openai', autoAdd: true },
  // ── 2026-10-28 官方目录迁移批（key 待注册；拿到 key 前 fetch 失败=不增删，安全）──
  // 聚合器/共享池平台一律 filter :free 或 free 关键词，防止付费行混入
  aclide:         { base: 'https://aclide.com/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  airforce:       { base: 'https://api.airforce/v1', style: 'openai', autoAdd: true },
  clod:           { base: 'https://api.clod.io/v1', style: 'openai', autoAdd: true },
  dreamprompting: { base: 'https://dreamprompting.com/api/v1', style: 'openai', autoAdd: true },
  electronhub:    { base: 'https://api.electronhub.ai/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  moondream:      { base: 'https://api.moondream.ai/v1', style: 'openai', autoAdd: true },
  radeon:         { base: 'https://developer.amd.com.cn/radeon/api/v1', style: 'openai', autoAdd: true },
  router9:        { base: 'https://api.router9.com/v1', style: 'openai', autoAdd: true },
  septor:         { base: 'https://api.septorlabs.com/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  waterfall:      { base: 'https://api.getwaterfall.org/v1', style: 'openai', autoAdd: true, filter: (id) => /free/i.test(id) },
  // Zro：/models 仅列免费 DeepSeek 行（2026-12-05 实测），无需 filter
  zro:            { base: 'https://zro.moonmath.ai/v1', style: 'openai', autoAdd: true },
  // NovAI：/models 是 119 行全量转售目录（付费为主，消耗 $2 赠金），filter 锁死官方免费档
  // 5 件套（chat 3 + cogview/cogvideox 媒体类不进 chat 表）。autoAdd 严禁放开。
  novai:          { base: 'https://aiapi-pro.com/v1', style: 'openai', autoAdd: true, filter: (id) => ['glm-4.7-flash', 'glm-4.6v-flash', 'glm-4.1v-thinking-flash'].includes(id) },
  // Kenari：103 行目录仅 11 个 :free 免费（其余 IDR 计费），filter 锁死 :free 后缀
  kenari:         { base: 'https://kenari.id/v1', style: 'openai', autoAdd: true, filter: (id) => id.endsWith(':free') },
  // Gizmo：:free 后缀免费档（qwen3.8-27b:free Frontier + 1M nemotron 系）
  gizmo:          { base: 'https://api.gizmoplatforms.com/api/v1', style: 'openai', autoAdd: true, filter: (id) => id.endsWith(':free') },
  // 100milionseek：/models 实测 2 个免费模型（deepseek-v4.1-flash-free 198K + jev-1.13-free），filter 防未来付费行混入
  '100milionseek': { base: 'https://100milionseek.top/v1', style: 'openai', autoAdd: true, filter: (id) => /[:\-]free$/.test(id) },
  // 书生·端砚「墨点计划」：官方目录 11 行 = 自有 Sage/Agents/Atria/书生-S2（极廉价，
  // 0.004~0.28 墨点/百万 token）+ 转售 DeepSeek/GLM/Kimi/Qwen（贵 2~3 个数量级）。
  // DeepSeek 12-09 用户点名收录（deepseek-v4.1-flash-1017，1000/4000 墨点，转售行里
  // 最便宜的）；GLM/Kimi/Qwen 仍排除（1000~68000 墨点，会烧掉每月赠送的墨点）；
  // intern-decision-4b 仅 systemone 协议，不收。
  inkstone:       { base: 'https://discovery-api.intern-ai.org.cn/v1', style: 'openai', autoAdd: true, filter: (id) => /^(sage-|agents-|atria-|intern-|deepseek-)/i.test(id) && !/decision/i.test(id) },
  // FreeModel：BYOK 聚合站（Telegram 一次性验证、无卡），免费档 5 模型共享每月
  // 1M token 配额（仪表盘每 30 天手动领取、不累积，GPT-6.2 Astra 按 1.5× 计），
  // 其余 12+ 行付费（kimi-k3 实测明确报 paid）——filter 锁死免费 5 件套，
  // autoAdd 严禁放开；30 RPM/400K TPM/3 并发；免费档输入会被存用于训练。
  freemodel:      { base: 'https://freemodel.in/v1', style: 'openai', autoAdd: true, filter: (id) => ['gpt-6.2-astra', 'grok-4.7', 'claude-haiku-5.5', 'glm-5.3-flash', 'deepseek-v4.1-flash-1017'].includes(id) },
};

export const OPENROUTER_PUBLIC_URL = 'https://openrouter.ai/api/v1/models';

export function isFreeOnOpenRouter(m) {
  return Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0;
}
