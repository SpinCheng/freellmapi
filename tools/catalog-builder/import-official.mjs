// 一次性/可复用：把官方 freellmapi 目录快照中指定平台的模型行导入本地目录。
// 用途：官方收录了新平台而我们尚无 key 时，先把模型行放进目录（网关注册了
// provider 后即可路由），key 由用户后续注册——fetch-models 拿到 key 后自动接管增删。
// 规则：
//  - 只做"新增"：platform|modelId 已在本地目录的行一律不动（本地是权威）
//  - 未列平台/已否决平台不碰；quirks/embeddings 等其他段落不动
//  - 导入后递增版本号（日期T秒数，必须严格大于 DB applied 与基准）并重新签名
// 用法：node tools/catalog-builder/import-official.mjs [snapshot.json] [platform,platform,...]
//   snapshot 默认 work/daily-discovery/_official-snapshot.json
//   platforms 缺省 = DEFAULT_PLATFORMS（2026-10-28 迁移批）

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, 'work');
const DIST = path.join(HERE, 'dist');
const KEYS = path.join(HERE, 'keys');
const { DB_PATH } = await import('./config.mjs');

// 2026-10-28 迁移批：官方 v2026.10.27 收录、我们未收录、且未否决的平台
// （logfare 隐私否决 / speka 评估否决 / speechify TTS 非 chat 不迁）
const DEFAULT_PLATFORMS = [
  'aclide', 'airforce', 'clod', 'dreamprompting', 'electronhub',
  'moondream', 'radeon', 'router9', 'septor', 'waterfall',
];

const snapshotPath = process.argv[2] ?? path.join(WORK, 'daily-discovery', '_official-snapshot.json');
const platforms = (process.argv[3] ?? DEFAULT_PLATFORMS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);

// ── 1. 载入 ────────────────────────────────────────────────────────────
const base = JSON.parse(fs.readFileSync(path.join(DIST, 'catalog.json'), 'utf8'));
const official = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
console.log(`[base] dist/catalog.json v${base.version}（${base.models.length} 模型）`);
console.log(`[src]  官方快照 v${official.version}（${official.models.length} 模型）`);

// ── 2. 导入 ────────────────────────────────────────────────────────────
const have = new Set(base.models.map((m) => `${m.platform}|${m.modelId}`));
let added = 0;
const perPlatform = {};
for (const m of official.models) {
  if (!platforms.includes(m.platform)) continue;
  if (have.has(`${m.platform}|${m.modelId}`)) continue;
  // 官方行原样保留（sizeLabel 可能是空串，规范化留给 build-catalog 的既有约定）
  base.models.push({ ...m });
  have.add(`${m.platform}|${m.modelId}`);
  added++;
  perPlatform[m.platform] = (perPlatform[m.platform] ?? 0) + 1;
}
for (const p of platforms) {
  console.log(`[import] ${p}: +${perPlatform[p] ?? 0}`);
}

// videoModels 同步导入：官方把视频行放在独立快照（media_models 表的来源），
// 我们的自建目录默认 videoModels: []（同步时会清空该表），因此请求平台在官方
// 有视频行的（如 novai:cogvideox-flash）在这里一并带入。合并语义：请求平台的
// 行整体替换，未请求平台的行保留（避免每轮导入抹掉之前平台导入的视频行）。
const officialVideo = (official.videoModels ?? []).filter((m) => platforms.includes(m.platform));
const requestedSet = new Set(platforms);
const keptVideo = (base.videoModels ?? []).filter((m) => !requestedSet.has(m.platform));
const beforeVideo = (base.videoModels ?? []).length;
base.videoModels = [...keptVideo, ...officialVideo];
if (base.videoModels.length || beforeVideo) {
  console.log(`[import] videoModels: ${beforeVideo} → ${base.videoModels.length}` +
    (base.videoModels.length ? ` (${base.videoModels.map((m) => m.platform + ':' + m.modelId).join(', ')})` : ''));
}
if (added === 0) {
  console.log('[done] 无可导入行，目录未变更');
  process.exit(0);
}

// ── 3. 规范化 + 版本号 ─────────────────────────────────────────────────
for (const m of base.models) {
  if (m.monthlyTokenBudget == null) m.monthlyTokenBudget = '';
  if (m.sizeLabel == null) m.sizeLabel = '';
  for (const k of ['intelligenceRank', 'speedRank']) {
    if (typeof m[k] !== 'number' || !Number.isFinite(m[k])) m[k] = 5;
  }
  for (const k of ['supportsVision', 'supportsTools', 'enabled']) {
    if (typeof m[k] !== 'boolean') m[k] = false;
  }
  if (!m.limits || typeof m.limits !== 'object') m.limits = { rpm: null, rpd: null, tpm: null, tpd: null };
}

let appliedVersion = '';
try {
  const Database = require('better-sqlite3');
  const db = new Database(DB_PATH, { readonly: true });
  appliedVersion = db.prepare("SELECT value FROM settings WHERE key='catalog_applied_version'").get()?.value ?? '';
  db.close();
} catch { /* 数据库不可用时退化为只对比基准 */ }

const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
const secOfDay = String(Math.floor((Date.now() % 86400000) / 1000)).padStart(5, '0');
let version = `${today}T${secOfDay}`;
for (let guard = 0; guard < 1000; guard++) {
  if (version > String(base.version) && version > String(appliedVersion)) break;
  version = `${today}T${String(Number(version.slice(today.length + 1)) + 1).padStart(5, '0')}`;
}
base.version = version;
base.generatedAt = new Date().toISOString();
base.counts = { models: base.models.length, quirks: base.quirks?.length ?? 0 };

// ── 4. 写出 + 签名 ─────────────────────────────────────────────────────
const bytes = Buffer.from(JSON.stringify(base, null, 2), 'utf8');
fs.writeFileSync(path.join(DIST, 'catalog.json'), bytes);

const privPath = path.join(KEYS, 'ed25519.pem');
const privateKey = crypto.createPrivateKey(fs.readFileSync(privPath, 'utf8'));
const sig = crypto.sign(null, bytes, privateKey).toString('base64');
fs.writeFileSync(path.join(DIST, 'catalog.sig'), sig);
fs.writeFileSync(path.join(DIST, 'version.txt'), version);

console.log(`\n[done] v${version} | 模型 ${base.models.length} 个（本次导入 +${added}）`);
console.log(`签名：dist/catalog.sig（${sig.length} chars）`);
console.log('目录源 :3099 直接生效（serve 每请求重读文件）；网关下轮 sync 或手动 POST /api/premium/sync 拉取');
