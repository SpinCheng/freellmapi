// 模型冒烟测试：对目录里每个模型发一条最小对话请求，实测连通性与付费状态
// 结果：work/smoke-report.json（按状态分类，含实际服务方 X-Routed-Via）
// 用法：node tools/catalog-builder/check-models.mjs [并发数=5]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, 'work');
fs.mkdirSync(WORK, { recursive: true });

const GW = process.env.GATEWAY_URL || 'http://127.0.0.1:3001';
const KEY = process.env.GATEWAY_KEY || require_key();
function require_key() {
  // 从 .env 之外没有别处存明文统一 key；用环境变量或在下方填入
  throw new Error('请设置 GATEWAY_KEY=<freellmapi-...> 环境变量');
}

const CONCURRENCY = Number(process.argv[2] ?? 5);
const TIMEOUT_MS = 30_000;

const res = await fetch(`${GW}/v1/models`, { headers: { Authorization: `Bearer ${KEY}` } });
if (!res.ok) throw new Error(`拉取模型列表失败 HTTP ${res.status}`);
const { data: models } = await res.json();
const targets = models
  .map((m) => m.id)
  .filter((id) => !['auto', 'fusion'].includes(id));
console.log(`待测模型: ${targets.length} 个（并发 ${CONCURRENCY}）`);

const results = [];
let done = 0;

async function testOne(id) {
  const r = {
    model: id,
    status: 'unknown',
    latencyMs: null,
    routedVia: null,
    error: null,
  };
  const started = Date.now();
  try {
    const payload = JSON.stringify({
      model: id,
      messages: [{ role: 'user', content: 'hi' }],
      // 思考型模型（Gemini 3.x / DeepSeek-R 系 / intern-s2…）的思考也占 max_tokens
      // 预算：给 8 时思考直接烧完、正文为空，网关报 "empty completion"→502 假阳性
      // （12-09 实测 Gemini 3.5/3.6-flash 8 失败、512 全通）。512 只影响单次请求上限，
      // 实际用量仍按需计费。
      max_tokens: 512,
      stream: false,
    });
    const post = () => fetch(`${GW}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let resp = await post();
    // 上游瞬时 5xx（思考模型偶发空正文等抖动）隔 3 秒重试一次：12-09 实测
    // gemini-4-hydrogen 约半数调用被上游抖动打死，单次采样会把"可用但不稳"
    // 误判成不可用。确定性拒绝（404/鉴权/配额）不重试，两轮判定逻辑不受影响。
    if (resp.status === 502 || resp.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      resp = await post();
    }
    r.latencyMs = Date.now() - started;
    r.routedVia = resp.headers.get('x-routed-via');
    if (resp.ok) {
      r.status = 'ok';
    } else {
      const body = await resp.text();
      let msg = body.slice(0, 200);
      try { msg = JSON.parse(body)?.error?.message?.slice(0, 200) ?? msg; } catch {}
      r.error = msg;
      // 顺序很重要：限流文案常含 "quota"，先判 429 再判付费，避免把限流误报成 paid
      if (/429|rate.?limit/i.test(msg)) r.status = 'rate_limited';
      else if (/out_of_credits|402|payment|insufficient/i.test(msg)) r.status = 'paid';
      else if (/context_length|too large/i.test(msg)) r.status = 'ok_ctx_only'; // 本身可用，8 token 也不影响判定为连通
      else if (/not (be )?found|unknown model|not supported|disabled/i.test(msg)) r.status = 'unavailable';
      else if (/timeout|timed out/i.test(msg)) r.status = 'timeout';
      else r.status = `http_${resp.status}`;
    }
  } catch (e) {
    r.latencyMs = Date.now() - started;
    r.status = e.name === 'TimeoutError' || /timeout/i.test(e.message) ? 'timeout' : 'network_error';
    r.error = String(e.message).slice(0, 120);
  }
  results.push(r);
  done++;
  if (done % 25 === 0) console.log(`  进度 ${done}/${targets.length}`);
}

const queue = [...targets];
const workers = Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const id = queue.shift();
    if (id) await testOne(id);
  }
});
await Promise.all(workers);

// ── 状态翻转检测：对比上一次报告，逮住"免费额度耗尽"的 freemium 模型 ──
const PREV = path.join(WORK, 'smoke-report.prev.json');
let transitions = null;
try {
  const prev = JSON.parse(fs.readFileSync(PREV, 'utf8'));
  const prevBy = new Map(prev.results.map((r) => [r.model, r.status]));
  const flips = results
    .map((r) => ({ model: r.model, from: prevBy.get(r.model), to: r.status }))
    .filter((t) => t.from !== undefined && t.from !== t.to);
  const exhausted = flips.filter((t) => /ok/.test(t.from) && /paid/.test(t.to));
  const recovered = flips.filter((t) => /paid/.test(t.from) && /ok/.test(t.to));
  transitions = {
    comparedWith: prev.testedAt,
    exhausted,   // ok → paid：免费额度用完（freemium 实锤）或额度类 credit 耗尽
    recovered,   // paid → ok：额度重置（如月度 credit 刷新）
    other: flips.filter((t) => !exhausted.includes(t) && !recovered.includes(t)),
  };
  console.log(`\n===== 状态翻转（对比 ${prev.testedAt}）=====`);
  console.log(`额度耗尽 ok→paid: ${exhausted.length} 个${exhausted.length ? ' ← ' + exhausted.map((t) => t.model).join(', ') : ''}`);
  console.log(`额度恢复 paid→ok: ${recovered.length} 个${recovered.length ? ' ← ' + recovered.map((t) => t.model).join(', ') : ''}`);
  console.log(`其他翻转: ${transitions.other.length} 个`);
} catch {
  console.log('\n（无历史报告，跳过翻转检测；下次运行起生效）');
}

// 汇总
const by = {};
for (const r of results) by[r.status] = (by[r.status] ?? 0) + 1;
console.log('\n===== 冒烟结果汇总 =====');
for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(`${k}: ${v}`);
const okLat = results.filter((r) => r.status === 'ok').map((r) => r.latencyMs).sort((a, b) => a - b);
if (okLat.length) console.log(`成功延迟: p50=${okLat[Math.floor(okLat.length / 2)]}ms p95=${okLat[Math.floor(okLat.length * 0.95)]}ms`);
fs.writeFileSync(path.join(WORK, 'smoke-report.json'), JSON.stringify({ testedAt: new Date().toISOString(), summary: by, transitions, results }, null, 2));
fs.copyFileSync(path.join(WORK, 'smoke-report.json'), PREV);
// 归档历史（供 build 的两轮独立判定取最近两份不同时间的报告；保留最近 10 份）
const HIST = path.join(WORK, 'smoke-history');
fs.mkdirSync(HIST, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.copyFileSync(path.join(WORK, 'smoke-report.json'), path.join(HIST, `smoke-${stamp}.json`));
const archives = fs.readdirSync(HIST).filter((f) => f.endsWith('.json')).sort();
while (archives.length > 10) fs.rmSync(path.join(HIST, archives.shift()));
console.log('\n明细已写入 work/smoke-report.json');

// ── 写入网关 DB settings.smoke_latest：速查卡等前端消费"近期实测可达"名单 ──
// 合并规则：最近 3 份 ≤14 天报告的并集，任一轮 ok/ok_ctx_only 即验证可达——
// 单轮冒烟会被平台限流误伤（ok 率被压低），多轮并集才是可达性的稳信号；
// 确定性死行的禁用仍由 build 的两轮规则负责，两者互补不重复。
try {
  const { createRequire } = await import('node:module');
  const require2 = createRequire(import.meta.url);
  const { DB_PATH } = await import('./config.mjs');
  const Database = require2('better-sqlite3');
  const db = new Database(DB_PATH);
  const runs = archives.slice(-3)
    .map((f) => JSON.parse(fs.readFileSync(path.join(HIST, f), 'utf8')))
    .filter((j) => Date.now() - Date.parse(j.testedAt) < 14 * 24 * 3600 * 1000);
  const okSet = new Set();
  const lastStatus = {};
  for (const j of runs) {
    for (const r of j.results) {
      lastStatus[r.model] = r.status;
      if (/^ok/.test(r.status)) okSet.add(r.model);
    }
  }
  const payload = {
    testedAt: runs.length ? runs[runs.length - 1].testedAt : null,
    okCount: okSet.size,
    ok: [...okSet],
    lastStatus,
  };
  db.prepare("INSERT INTO settings (key, value) VALUES ('smoke_latest', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(payload));
  db.close();
  console.log(`[db] smoke_latest 已写入（验证可达 ${okSet.size} 个，合并最近 ${runs.length} 轮）`);
} catch (e) {
  console.warn(`[db] smoke_latest 写入失败（不影响冒烟报告）：${e.message}`);
}

// 失败清单（速览）
const bad = results.filter((r) => !String(r.status).startsWith('ok'));
console.log(`\n非 ok 状态 ${bad.length} 个（前 20）：`);
bad.slice(0, 20).forEach((r) => console.log(`  [${r.status}] ${r.model} ← ${(r.error ?? '').slice(0, 70)}`));
