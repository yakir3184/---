// בדיקות אוטומטיות לחוקי המסד וההרשאות, מול Supabase מקומי.
// הרצה: npm run test:db   (דורש `npx supabase start` ו-`npx supabase db reset`)
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

const URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!ANON) throw new Error('SUPABASE_ANON_KEY missing');

const sql = (q) => execSync(`psql "${DB}" -tAc ${JSON.stringify(q)}`).toString().trim();
const run = Date.now();
const mk = () => createClient(URL, ANON, { auth: { persistSession: false } });

async function signUp(email, name) {
  const c = mk();
  const { error } = await c.auth.signUp({ email, password: 'Test-123456', options: { data: { full_name: name, phone: '050-0000000' } } });
  if (error) throw error;
  return c;
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('✔', name); }
  catch (e) { console.error('✘', name, '\n  ', e.message); process.exitCode = 1; }
}

const pmEmail = `pm${run}@test.local`;
sql(`update app_settings set value = '["${pmEmail}"]' where key='bootstrap_pm_emails'`);

const pm = await signUp(pmEmail, 'מנהל פרויקט');
const fm = await signUp(`fm${run}@test.local`, 'מנהל עבודה');
const viewer = await signUp(`v${run}@test.local`, 'צופה');
const fmId = (await fm.auth.getUser()).data.user.id;
const viewerId = (await viewer.auth.getUser()).data.user.id;
const pmId = (await pm.auth.getUser()).data.user.id;

const { data: sites } = await pm.from('sites').select('*').order('name');
const mohaliver = sites.find((s) => s.name === 'מוהליבר 3');
const alkalai = sites.find((s) => s.name === 'אלקלעי 5');

await test('bootstrap PM is active pm', async () => {
  const { data } = await pm.from('profiles').select('role,status').eq('id', pmId).single();
  assert.deepEqual(data, { role: 'pm', status: 'active' });
});

await test('new user is pending and sees nothing', async () => {
  const { data: s } = await fm.from('sites').select('id');
  assert.equal(s.length, 0);
  const { data: sup } = await fm.from('suppliers').select('id');
  assert.equal(sup.length, 0);
  const { data: me } = await fm.from('profiles').select('status').eq('id', fmId).single();
  assert.equal(me.status, 'pending');
});

await test('PM gets notification about pending user', async () => {
  const { data } = await pm.from('notifications').select('*').eq('kind', 'user_pending');
  assert.ok(data.length >= 2);
});

await test('pending user cannot approve himself', async () => {
  await fm.from('profiles').update({ status: 'active' }).eq('id', fmId);
  assert.equal(sql(`select status from profiles where id='${fmId}'`), 'pending');
});

await test('PM approves foreman with access to one site', async () => {
  let r = await pm.from('profiles').update({ status: 'active' }).eq('id', fmId);
  assert.ifError(r.error);
  r = await pm.from('site_access').insert({ user_id: fmId, site_id: mohaliver.id });
  assert.ifError(r.error);
  const { data } = await fm.from('sites').select('name');
  assert.deepEqual(data.map((s) => s.name), ['מוהליבר 3']);
});

let concreteId;
await test('concrete delivery note is optional; pump still requires one', async () => {
  const c = await fm.from('events').insert({
    site_id: mohaliver.id, work_date: sql('select israel_today()'), type_key: 'concrete',
    data: { qty: 12, concrete_type: 'ב-30', aggregate: 'עד"ש', additives: ['זייפקס', 'מוסף מיוחד'], element: ['תקרה', 'עמודים'] },
  }).select().single();
  assert.ifError(c.error);
  assert.equal(c.data.doc_required, false);
  const sup = (await fm.from('suppliers').select('id,name').eq('name', 'אלמצרי').single()).data;
  const { data, error } = await fm.from('events').insert({
    site_id: mohaliver.id, work_date: sql('select israel_today()'), type_key: 'pump',
    supplier_id: sup.id, data: { pumped_qty: 12 }, notes: 'בדיקה',
  }).select().single();
  assert.ifError(error);
  assert.equal(data.doc_required, true);
  assert.equal(data.has_doc, false);
  assert.equal(data.reported_by, fmId);
  assert.equal(data.is_late, false);
  concreteId = data.id;
});

await test('Sri Lanka worker cannot be reported twice on the same day', async () => {
  await pm.from('site_access').insert({ user_id: fmId, site_id: alkalai.id });
  const today = sql('select israel_today()');
  let r = await fm.from('events').insert({ site_id: mohaliver.id, work_date: today, type_key: 'srilanka', data: { worker: 'גונה', start_time: '07:00', end_time: '16:30' } });
  assert.ifError(r.error);
  r = await fm.from('events').insert({ site_id: alkalai.id, work_date: today, type_key: 'srilanka', data: { worker: 'גונה', start_time: '07:00', end_time: '12:00' } });
  assert.ok(r.error);
  assert.match(r.error.message, /מוהליבר 3/);
  r = await fm.from('events').insert({ site_id: alkalai.id, work_date: today, type_key: 'srilanka', data: { worker: 'טושרה', start_time: '07:00', end_time: '12:00' } });
  assert.ifError(r.error);
  await pm.from('site_access').delete().eq('user_id', fmId).eq('site_id', alkalai.id);
});

await test('crane operator suppliers: only אבו יחיא; trucks: no אמסיס', async () => {
  const { data } = await pm.from('suppliers').select('name,categories');
  const op = data.filter((s) => s.categories.includes('crane_operator')).map((s) => s.name);
  assert.deepEqual(op, ['אבו יחיא']);
  assert.ok(!data.find((s) => s.name === 'אמסיס').categories.includes('trucks'));
});

await test('foreman cannot report in another site', async () => {
  const { error } = await fm.from('events').insert({ site_id: alkalai.id, work_date: sql('select israel_today()'), type_key: 'concrete', data: {} });
  assert.ok(error);
});

await test('future date rejected, past date marked late', async () => {
  let r = await fm.from('events').insert({ site_id: mohaliver.id, work_date: sql(`select israel_today()+1`), type_key: 'manpower', data: { workers: 3 } });
  assert.ok(r.error);
  r = await fm.from('events').insert({ site_id: mohaliver.id, work_date: sql(`select israel_today()-1`), type_key: 'manpower', data: { workers: 3 } }).select().single();
  assert.ifError(r.error);
  assert.equal(r.data.is_late, true);
});

await test('uploading a doc marks event has_doc', async () => {
  const path = `${mohaliver.id}/${concreteId}/p1.jpg`;
  const up = await fm.storage.from('attachments').upload(path, new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }));
  assert.ifError(up.error);
  const r = await fm.from('attachments').insert({ event_id: concreteId, site_id: mohaliver.id, kind: 'doc', storage_path: path });
  assert.ifError(r.error);
  const { data } = await fm.from('events').select('has_doc').eq('id', concreteId).single();
  assert.equal(data.has_doc, true);
});

await test('foreman cannot upload into another site folder', async () => {
  const up = await fm.storage.from('attachments').upload(`${alkalai.id}/x/p.jpg`, new Blob([new Uint8Array([1])], { type: 'image/jpeg' }));
  assert.ok(up.error);
});

await test('cannot close day with unmarked sections', async () => {
  const { error } = await fm.rpc('close_day', { p_site: mohaliver.id, p_date: sql('select israel_today()'), p_marks: {}, p_plan: '', p_notes: '' });
  assert.ok(error);
  assert.match(error.message, /לא סומנו/);
});

await test('close day after marking all empty sections, then day is locked', async () => {
  const marks = { progress: 'none', manpower: 'none', rebar: 'none', supply: 'none', containers: 'none', cranes: 'none', services: 'none', inspections: 'none', exceptions: 'none' };
  let r = await fm.rpc('close_day', { p_site: mohaliver.id, p_date: sql('select israel_today()'), p_marks: marks, p_plan: 'יציקת תקרה', p_notes: '' });
  assert.ifError(r.error);
  r = await fm.from('events').update({ data: { pumped_qty: 13 } }).eq('id', concreteId);
  assert.ok(r.error, 'edit without reason should fail');
  r = await fm.from('events').update({ data: { pumped_qty: 13 }, amendment_reason: 'טעות בהקלדה' }).eq('id', concreteId).select().single();
  assert.ifError(r.error);
  assert.equal(r.data.is_amended, true);
  r = await fm.from('events').update({ doc_number: '12345' }).eq('id', concreteId);
  assert.ifError(r.error, 'adding doc number after close is allowed');
});

await test('free-text supplier is pending + PM notified; merge moves events', async () => {
  const { data: s, error } = await fm.from('suppliers').insert({ name: `אל מאצרי ${run}`, categories: ['pump'] }).select().single();
  assert.ifError(error);
  assert.equal(s.status, 'pending');
  const ev = await fm.from('events').insert({ site_id: mohaliver.id, work_date: sql('select israel_today()-2'), type_key: 'pump', supplier_id: s.id, data: { pumped_qty: 20 } }).select().single();
  assert.ifError(ev.error);
  const { data: n } = await pm.from('notifications').select('*').eq('kind', 'supplier_pending').eq('body', s.name);
  assert.equal(n.length, 1);
  const target = (await pm.from('suppliers').select('id').eq('name', 'אלמצרי').single()).data;
  const m = await pm.rpc('merge_supplier', { p_from: s.id, p_into: target.id });
  assert.ifError(m.error);
  const { data: moved } = await pm.from('events').select('supplier_id').eq('id', ev.data.id).single();
  assert.equal(moved.supplier_id, target.id);
});

await test('closed site: no reporting, history still visible', async () => {
  let r = await pm.from('sites').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', mohaliver.id);
  assert.ifError(r.error);
  r = await fm.from('events').insert({ site_id: mohaliver.id, work_date: sql('select israel_today()'), type_key: 'manpower', data: { workers: 1 } });
  assert.ok(r.error);
  const { data } = await fm.from('events').select('id').eq('site_id', mohaliver.id);
  assert.ok(data.length >= 2);
  await pm.from('sites').update({ status: 'active', closed_at: null }).eq('id', mohaliver.id);
});

await test('report access: viewer sees only allowed site, read-only', async () => {
  await pm.from('profiles').update({ status: 'active' }).eq('id', viewerId);
  let { data } = await viewer.from('events').select('id');
  assert.equal(data.length, 0);
  await pm.from('report_access').insert({ user_id: viewerId, site_id: mohaliver.id, can_export: false });
  ({ data } = await viewer.from('events').select('id'));
  assert.ok(data.length >= 2);
  const r = await viewer.from('events').insert({ site_id: mohaliver.id, work_date: sql('select israel_today()'), type_key: 'manpower', data: {} });
  assert.ok(r.error);
});

await test('substitute access expires', async () => {
  await pm.from('site_access').insert({ user_id: viewerId, site_id: alkalai.id, valid_until: sql('select israel_today()-1') });
  const r = await viewer.from('events').insert({ site_id: alkalai.id, work_date: sql('select israel_today()'), type_key: 'manpower', data: {} });
  assert.ok(r.error);
});

await test('audit log records changes', async () => {
  const { data } = await pm.from('audit_log').select('action').eq('table_name', 'events').eq('row_id', concreteId);
  assert.ok(data.some((d) => d.action === 'UPDATE'));
});

await test('blocked user loses access', async () => {
  await pm.from('profiles').update({ status: 'blocked' }).eq('id', fmId);
  const { data } = await fm.from('sites').select('id');
  assert.equal(data.length, 0);
});

console.log(`\n${passed} tests passed`);
