// بيجيب نتايج الدوري المصري من TheSportsDB (مجاني) ويحسب الجدول ويكتب data.json
// بيشتغل على GitHub Actions كل 15 دقيقة. مفيش مفاتيح سرية.
import fs from 'node:fs';

const API = 'https://www.thesportsdb.com/api/v1/json/123';
const LID = 4829;                       // Egyptian Premier League
const SEASON = process.env.SEASON || '2026-2027';

const base = JSON.parse(fs.readFileSync('base.json', 'utf8'));   // الجدول بعد الجولة 9 + نتايج مضافة يدويًا
let prev = {};
try { prev = JSON.parse(fs.readFileSync('data.json', 'utf8')); } catch (e) {}

const AR = {
  zamalek: 'الزمالك', almasry: 'المصري', masry: 'المصري', pyramids: 'بيراميدز', alahly: 'الأهلي', ahly: 'الأهلي',
  ceramicacleopatra: 'سيراميكا كليوباترا', ceramica: 'سيراميكا كليوباترا',
  alittihadalexandria: 'الاتحاد السكندري', ittihadalexandria: 'الاتحاد السكندري', alittihad: 'الاتحاد السكندري', ittihad: 'الاتحاد السكندري',
  almokawloonalarab: 'المقاولون العرب', mokawloonalarab: 'المقاولون العرب', mokawloon: 'المقاولون العرب',
  modernsport: 'مودرن سبورت', modernfuture: 'مودرن سبورت',
  nationalbankofegypt: 'البنك الأهلي', nbe: 'البنك الأهلي', bankalahly: 'البنك الأهلي',
  smouha: 'سموحة', zed: 'زد', zedfc: 'زد', enppi: 'إنبي',
  ghazlelmahalla: 'غزل المحلة', ghazlalmahalla: 'غزل المحلة', ghazlmahalla: 'غزل المحلة',
  petrojet: 'بتروجت', talaeaelgaish: 'طلائع الجيش', talaelgaish: 'طلائع الجيش', talaealgaish: 'طلائع الجيش',
  wadidegla: 'وادي دجلة', elqanah: 'القناة', qanah: 'القناة', alqanah: 'القناة',
  asyutpetroleum: 'بترول أسيوط', petroleumasyut: 'بترول أسيوط', petroleumasyout: 'بترول أسيوط',
  abouqirfertilizers: 'أبو قير للأسمدة', abuqirfertilizers: 'أبو قير للأسمدة', abouqir: 'أبو قير للأسمدة',
  elgounah: 'الجونة', elgouna: 'الجونة', gouna: 'الجونة', algouna: 'الجونة',
};
const norm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const ar = s => AR[norm(s)];

const sleep = ms => new Promise(r => setTimeout(r, ms));
let okCalls = 0, failCalls = 0;
async function get(path) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(API + path, { headers: { accept: 'application/json' } });
      if (r.status === 429) { await sleep(65000); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      okCalls++;
      await sleep(2200);                   // الحد المجاني 30 طلب في الدقيقة
      return j || {};
    } catch (e) {
      console.warn('طلب فشل', path, e.message);
      await sleep(3000);
    }
  }
  failCalls++;
  return {};
}

const all = new Map();
const add = arr => (arr || []).forEach(e => {
  if (e && e.idEvent && (!e.idLeague || String(e.idLeague) === String(LID))) all.set(String(e.idEvent), e);
});

add((await get(`/eventsseason.php?id=${LID}&s=${SEASON}`)).events);
add((await get(`/eventspastleague.php?id=${LID}`)).events);
add((await get(`/eventsnextleague.php?id=${LID}`)).events);
let empty = 0, maxR = 0;
const bumpR = () => { for (const e of all.values()) maxR = Math.max(maxR, Number(e.intRound) || 0); };
bumpR();
for (let r = Math.max(1, maxR - 1); r <= 45 && !(empty >= 2 && r > maxR); r++) {
  const ev = (await get(`/eventsround.php?id=${LID}&r=${r}&s=${SEASON}`)).events;
  if (ev && ev.length) { add(ev); empty = 0; bumpR(); } else empty++;
}
console.log('events seen:', all.size, '| calls ok:', okCalls, 'failed:', failCalls);
if (okCalls === 0) { console.error('ما قدرتش أوصل لـ TheSportsDB خالص'); process.exit(1); }

const when = e => e.strTimestamp ? new Date(e.strTimestamp.endsWith('Z') ? e.strTimestamp : e.strTimestamp + 'Z')
  : new Date((e.dateEvent || '1970-01-01') + 'T' + (e.strTime || '12:00:00') + 'Z');
const num = v => (v === null || v === undefined || v === '') ? null : Number(v);
const isDone = e => num(e.intHomeScore) !== null && num(e.intAwayScore) !== null &&
  (/ft|finish|aet|pen|full/i.test(e.strStatus || '') || when(e).getTime() < Date.now() - 3 * 3600e3);

const warnings = [];
const seen = [], upcoming = [];
for (const e of all.values()) {
  const h = ar(e.strHomeTeam), a = ar(e.strAwayTeam);
  if (!h || !a) { warnings.push('اسم فريق مش معروف: ' + e.strHomeTeam + ' / ' + e.strAwayTeam); continue; }
  const t = when(e), item = { id: String(e.idEvent), d: t.toISOString(), h, a, r: e.intRound ? Number(e.intRound) : null };
  if (isDone(e)) seen.push({ ...item, hs: num(e.intHomeScore), as: num(e.intAwayScore) });
  else if (t.getTime() > Date.now() - 3 * 3600e3) upcoming.push(item);
}

// المباريات المحسوبة: (الماتشات اللي أضفتها يدوي + اللي اتحسبت قبل كده + الجديد). المفتاح: صاحب الأرض|الضيف
const counted = new Map();
const key = m => m.h + '|' + m.a;
for (const m of base.seed || []) counted.set(key(m), m);
for (const m of prev.counted || []) counted.set(key(m), m);
const cutoff = base.cutoff;
for (const m of seen) if (m.d.slice(0, 10) >= cutoff) counted.set(key(m), { d: m.d, h: m.h, a: m.a, hs: m.hs, as: m.as, r: m.r });

const T = new Map(base.table.map(r => [r[0], r.slice()]));
for (const m of counted.values()) {
  const H = T.get(m.h), A = T.get(m.a);
  if (!H || !A) { warnings.push('فريق مش في الجدول: ' + m.h + ' / ' + m.a); continue; }
  for (const [r, gf, ga] of [[H, m.hs, m.as], [A, m.as, m.hs]]) {
    r[1]++; r[5] += gf; r[6] += ga;
    if (gf > ga) { r[2]++; r[7] += 3; } else if (gf === ga) { r[3]++; r[7]++; } else r[4]++;
  }
}
const league = [...T.values()].sort((x, y) => y[7] - x[7] || (y[5] - y[6]) - (x[5] - x[6]) || y[5] - x[5]);
const gfSum = league.reduce((s, r) => s + r[5], 0), gaSum = league.reduce((s, r) => s + r[6], 0);
if (gfSum !== gaSum) { console.error('الجدول مش متوازن (له ≠ عليه)', gfSum, gaSum); process.exit(1); }

const results = [...counted.values()].sort((x, y) => (y.d < x.d ? -1 : 1)).slice(0, 30);
upcoming.sort((x, y) => (x.d < y.d ? -1 : 1));
const out = {
  season: SEASON, source: 'TheSportsDB', cutoff,
  league, results, fixtures: upcoming.slice(0, 30),
  counted: [...counted.values()], warnings,
};
const strip = o => JSON.stringify({ ...o, updated: undefined });
if (strip(out) === strip(prev)) { console.log('مفيش تغيير.'); process.exit(0); }
out.updated = new Date().toISOString();
fs.writeFileSync('data.json', JSON.stringify(out, null, 1));
console.log('اتحدّث data.json | نتايج محسوبة:', counted.size, '| تحذيرات:', warnings.length);
warnings.forEach(w => console.warn(w));
