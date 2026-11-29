import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:8081';
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const roles = ['seeker', 'company', 'admin'];
let total = 0, passed = 0;
const failed = [];

for (const role of roles) {
  const profile = mkdtempSync(join(tmpdir(), `ag-ui-${role}-`));
  const html = execFileSync(EDGE, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--autoplay-policy=no-user-gesture-required',
    `--user-data-dir=${profile}`, '--virtual-time-budget=180000', '--dump-dom',
    `${BASE}/_tests/ui.html?role=${role}`,
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 240000, stdio: ['ignore', 'pipe', 'ignore'] });

  const m = html.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  const text = (m ? m[1] : '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
  let rep;
  try { rep = JSON.parse(text); } catch { console.error(`[${role}] 输出无法解析：${text.slice(0, 200)}`); failed.push(role + ' 无输出'); continue; }
  for (const r of rep.results) {
    total++; if (r.ok) passed++; else failed.push(`${r.name}（${r.detail}）`);
    console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  }
}
console.log(`\n小结：${passed}/${total} 通过`);
if (failed.length) { console.log('失败项：', failed.join(' | ')); process.exit(1); }
