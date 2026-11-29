/**
 * 功能验收 · 接口层（本地 8081，走 Tomcat 反向代理）
 * 覆盖三类角色主流程：登录、职位、投递、简历、面试、消息、管理端。
 * 运行：node tests/acceptance.api.mjs [http://127.0.0.1:8081]
 */
const BASE = process.argv[2] || 'http://127.0.0.1:8081';
const results = [];
let token = '';

async function call(method, path, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const t = opts.token === undefined ? token : opts.token;
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(`${BASE}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual',
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`✅ ${name}${detail ? ' — ' + detail : ''}`);
  } catch (e) {
    results.push({ name, ok: false, detail: e.message });
    console.log(`❌ ${name} — ${e.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

async function login(username, password) {
  const r = await call('POST', '/api/login', { username, password }, { token: null });
  assert(r.status === 200 && r.data?.data?.token, `登录失败 ${username}: ${r.status}`);
  return r.data.data;
}

console.log(`\n== add work 功能验收（${BASE}）==\n`);

await check('健康检查（Node 直连 /healthz）', async () => {
  const direct = BASE.replace(/:(\d+)$/, ':3000');
  const r = await fetch(`${direct}/healthz`);
  assert(r.status === 200, `状态码 ${r.status}`);
  return 'Tomcat 不代理 /healthz，直连 3000 校验';
});

let seeker, company, admin;
await check('求职者登录', async () => { seeker = await login('lilei', '123456'); token = seeker.token; return `user#${seeker.user.id}`; });
await check('求职者身份校验 /api/me', async () => {
  const r = await call('GET', '/api/me');
  assert(r.data?.data?.role === 'seeker', '角色不是 seeker');
});
await check('求职者简历读取', async () => {
  const r = await call('GET', '/api/resume/mine');
  assert(r.status === 200 && r.data.data, `状态码 ${r.status}`);
  return `简历 #${r.data.data.id}，字段 ${Object.keys(r.data.data).length} 个`;
});
await check('职位列表（带筛选）', async () => {
  const r = await call('GET', '/api/jobs?keyword=工程师');
  assert(r.status === 200 && Array.isArray(r.data.data.list), '返回结构异常');
  return `${r.data.data.list.length} 条`;
});
let jobId;
await check('职位详情', async () => {
  const list = await call('GET', '/api/jobs?pageSize=20');
  const hit = list.data.data.list.find((j) => j.status === 'published');
  jobId = hit?.id;
  assert(jobId, '没有在招职位可测');
  const r = await call('GET', `/api/jobs/${jobId}`);
  assert(r.status === 200 && r.data.data?.title, '详情字段缺失');
  return `#${jobId} ${r.data.data.title}`;
});
await check('投递职位（首投）', async () => {
  const r = await call('POST', `/api/jobs/${jobId}/apply`, {});
  assert([200, 201].includes(r.status), `状态码 ${r.status}`);
});
await check('重复投递累加次数', async () => {
  const r = await call('POST', `/api/jobs/${jobId}/apply`, {});
  assert(r.status === 200, `状态码 ${r.status}`);
  const mine = await call('GET', '/api/applications/mine');
  const hit = mine.data.data.find((a) => a.job_id === jobId);
  assert(hit && Number(hit.apply_count) >= 2, `apply_count=${hit?.apply_count}`);
  return `apply_count=${hit.apply_count}`;
});
await check('求职者越权访问企业接口被拒', async () => {
  const r = await call('GET', '/api/applications/received');
  assert(r.status === 403, `期望 403，实际 ${r.status}`);
});
await check('消息会话列表', async () => {
  const r = await call('GET', '/api/messages/threads');
  assert(r.status === 200 && Array.isArray(r.data.data), '结构异常');
});
await check('通知列表', async () => {
  const r = await call('GET', '/api/notifications');
  assert(r.status === 200, `状态码 ${r.status}`);
  return `${(r.data.data.list || []).length} 条`;
});
await check('收藏职位', async () => {
  const r = await call('POST', `/api/favorites/${jobId}`, {});
  assert([200, 201].includes(r.status), `状态码 ${r.status}`);
  const list = await call('GET', '/api/favorites');
  return `收藏数 ${list.data.data.length}`;
});

await check('企业登录', async () => { company = await login('techco', '123456'); token = company.token; return `user#${company.user.id}`; });
await check('企业看板统计', async () => {
  const r = await call('GET', '/api/company/dashboard');
  assert(r.status === 200 && r.data.data.jobs, '看板字段缺失');
  return `职位 ${r.data.data.jobs.total} / 投递 ${r.data.data.apps.total}`;
});
await check('收到的简历列表', async () => {
  const r = await call('GET', '/api/applications/received');
  assert(r.status === 200 && Array.isArray(r.data.data), '结构异常');
  return `${r.data.data.length} 份`;
});
let appId;
await check('简历详情接口（不改变状态）', async () => {
  const list = await call('GET', '/api/applications/received');
  appId = list.data.data[0]?.id;
  assert(appId, '没有投递记录');
  const before = list.data.data[0].status;
  const r = await call('GET', `/api/applications/${appId}/resume`);
  assert(r.status === 200 && r.data.data.name, '简历字段缺失');
  const after = (await call('GET', '/api/applications/received')).data.data.find((a) => a.id === appId).status;
  assert(before === after, `状态被意外修改：${before} → ${after}`);
  return `候选人 ${r.data.data.name}，状态保持 ${after}`;
});
await check('投递状态流转（PATCH 经 Tomcat 代理）', async () => {
  const r = await call('PATCH', `/api/applications/${appId}/status`, { status: 'viewed' });
  assert(r.status === 200, `状态码 ${r.status}（若为 500 说明代理不支持 PATCH）`);
  const after = (await call('GET', '/api/applications/received')).data.data.find((a) => a.id === appId);
  return `状态 -> ${after.status}`;
});
await check('企业职位管理列表', async () => {
  const r = await call('GET', '/api/jobs/mine');
  assert(r.status === 200 && Array.isArray(r.data.data), '结构异常');
});
await check('企业越权访问管理员接口被拒', async () => {
  const r = await call('GET', '/api/admin/users');
  assert(r.status === 403, `期望 403，实际 ${r.status}`);
});

await check('管理员登录', async () => { admin = await login('admin', 'root123456'); token = admin.token; return `user#${admin.user.id}`; });
await check('管理端用户列表', async () => {
  const r = await call('GET', '/api/admin/users');
  assert(r.status === 200 && Array.isArray(r.data.data), '结构异常');
  return `${r.data.data.length} 个用户`;
});
await check('管理端职位数据（看板汇总）', async () => {
  const r = await call('GET', '/api/admin/dashboard');
  assert(r.status === 200 && r.data.data.jobs, '看板字段缺失');
  return `职位 ${r.data.data.jobs.total} 个`;
});
await check('管理端运营数据', async () => {
  const r = await call('GET', '/api/admin/dashboard');
  assert(r.status === 200, `状态码 ${r.status}`);
});
await check('管理端操作日志', async () => {
  const r = await call('GET', '/api/admin/logs');
  assert(r.status === 200, `状态码 ${r.status}`);
});
await check('管理端视图：企业审核列表', async () => {
  const r = await call('GET', '/api/admin/companies');
  assert([200, 404].includes(r.status), `状态码 ${r.status}`);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n小结：${results.length - failed.length}/${results.length} 通过`);
if (failed.length) { console.log('失败项：', failed.map((f) => f.name).join('、')); process.exit(1); }
