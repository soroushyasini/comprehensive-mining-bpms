'use strict';

const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

const base = new URL(process.env.EMCORE_BOREHOLES_TEST_URL || 'http://127.0.0.1:33426');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use the loopback fixture only');

function client(actor) {
  let cookie = '', token = '';
  return async function (endpoint, action, fields = {}, expected = 200, csrf = true, files = []) {
    let body = new URLSearchParams({ action, ...fields });
    if (files.length) {
      body = new FormData();
      Object.entries({ action, image_count: files.length, ...fields }).forEach(([name, value]) => body.set(name, value));
      files.forEach(([name, content]) => body.append('report_images[]', new Blob([content]), name));
    }
    const response = await fetch(new URL(`/emcore_api/${endpoint}.php`, base), {
      method: 'POST',
      headers: { Cookie: cookie, 'X-CSRF-Token': csrf ? token : '', 'X-Borehole-Fixture-Actor': actor },
      body,
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    if (action.startsWith('image_') && response.ok) {
      assert.equal(response.status, expected);
      return { bytes: Buffer.from(await response.arrayBuffer()), headers: response.headers };
    }
    const text = await response.text();
    assert.equal(response.status, expected, `${endpoint}/${action}: ${text}`);
    const json = JSON.parse(text);
    if (json.csrf_token) token = json.csrf_token;
    return json;
  };
}

async function run() {
  const admin = client('admin'), reader = client('reader'), anonymous = client('anonymous');
  const registry = 'emcore_boreholes', reports = 'emcore_drilling_reports', analytics = 'emcore_drilling_analytics';
  const boreholeCode = 'Fixture_' + randomBytes(5).toString('hex');
  const mine = 1, otherMine = 2;
  const basic = { mine_id: mine, borehole_code: boreholeCode };
  const initial = await admin(registry, 'lookups');
  assert.ok(initial.data.mines.some((row) => Number(row.id) === mine));
  assert.ok(!initial.data.mines.some((row) => Number(row.id) === 3), 'Retired mine must not appear');
  await anonymous(registry, 'list', {}, 401);
  await admin(registry, 'create', basic, 403, false);
  await admin(registry, 'create', { ...basic, mine_id: 3 }, 422);
  await admin(registry, 'create', { ...basic, profile_completion_date_fa: '1403/01/03' }, 422);
  await admin(registry, 'create', { ...basic, dip_deg: 91 }, 422);
  await admin(registry, 'create', { ...basic, profile_start_date_fa: '1403/07/31' }, 422);

  const empty = await admin(registry, 'create', basic, 201);
  await admin(registry, 'create', basic, 409);
  const other = await admin(registry, 'create', { ...basic, mine_id: otherMine }, 201);
  const get = async (who = admin) => (await who(registry, 'get', { id: empty.id })).data;
  const emptyProfile = await get();
  assert.equal(emptyProfile.profile_depth_m, null);
  assert.deepEqual(emptyProfile.daily_report_summary, { report_count: 0, first_report_date_fa: null,
    last_report_date_fa: null, first_start_depth: null, latest_end_depth: null });
  assert.deepEqual((await admin(registry, 'list', { mine_id: mine, search: boreholeCode })).data.map((row) => Number(row.id)), [empty.id]);
  assert.equal((await admin(registry, 'list', { search: '%_' })).meta.total, 0, 'Wildcard characters should be searched literally');
  assert.equal((await reader(registry, 'lookups')).permissions.can_update, 0);
  assert.equal((await get(reader)).daily_report_summary, null);
  await reader(registry, 'create', { ...basic, borehole_code: boreholeCode + '-denied' }, 403);
  await reader(analytics, 'progression_lookups', {}, 403);

  const reportLookups = await admin(reports, 'lookups');
  const rigId = reportLookups.data.rigs[0].id;
  const present = (lookup, id = empty.id) => lookup.data.boreholes.some((row) => Number(row.id) === id);
  assert.ok(present(reportLookups));
  assert.ok(!present(await admin(analytics, 'progression_lookups')));

  const profile = { ...basic, profile_depth_m: '۲۲۰٫۵', collar_x: '-0.2500', collar_y: '0', azimuth_deg: 0, dip_deg: 90,
    profile_start_date_fa: '۱۴۰۳/۰۱/۰۱', profile_completion_date_fa: '1403/01/03', profile_drilling_status: 'completed' };
  const firstProfile = await admin(registry, 'update', { id: empty.id, lock_version: 1, ...profile, completion_confirmed: '1' });
  assert.equal(firstProfile.lock_version, 2);
  await admin(registry, 'update', { id: empty.id, lock_version: 1, ...profile }, 409);

  const report = { borehole_id: empty.id, rig_id: rigId, report_date_fa: '1403/01/02', shift: 'NIGHT',
    operation_state: 'drilling', drill_start_depth: 200, drill_end_depth: 215.7, start_time: '19:00', rig_hours: '4431.25' };
  await admin(reports, 'create', { ...report, rig_hours: '-1' }, 422);
  await admin(reports, 'create', { ...report, rig_hours: '4431.257' }, 422);
  const pq = { has_pq: '1', pq_start_depth: '200.25', pq_end_depth: '205.50' };
  await admin(reports, 'create', { ...report, ...pq, pq_end_depth: '' }, 422);
  await admin(reports, 'create', { ...report, ...pq, pq_end_depth: '199.99' }, 422);
  const firstLinked = await admin(reports, 'create', { ...report, ...pq }, 201);
  const earlier = await admin(reports, 'create', { ...report, start_time: '07:00', shift: 'DAY', drill_end_depth: 211 }, 201);
  const withPq = (await admin(reports, 'get', { id: firstLinked.id })).data;
  assert.equal(Number(withPq.rig_hours), 4431.25);
  assert.equal(Number(withPq.has_pq), 1);
  assert.deepEqual([Number(withPq.pq_start_depth), Number(withPq.pq_end_depth)], [200.25, 205.5]);
  assert.equal(Number(withPq.drill_amount), 15.7);
  const ordered = { borehole_id: empty.id, sort: 'drill_end_depth', direction: 'asc', page_size: 1 };
  assert.equal(Number((await admin(reports, 'list', ordered)).data[0].id), earlier.id);
  assert.equal(Number((await admin(reports, 'list', { ...ordered, page: 2 })).data[0].id), firstLinked.id);
  assert.equal(Number((await admin(reports, 'list', { ...ordered, direction: 'desc' })).data[0].id), firstLinked.id);
  const byPq = { borehole_id: empty.id, sort: 'has_pq', direction: 'asc' };
  const pqRows = (await admin(reports, 'list', byPq)).data;
  assert.deepEqual(pqRows.map((row) => Number(row.has_pq)), [0, 1]);
  assert.equal(Number((await admin(reports, 'list', { ...byPq, direction: 'desc' })).data[0].id), firstLinked.id);
  await admin(reports, 'list', { sort: 'unknown' }, 422);
  await admin(reports, 'list', { direction: 'no' }, 422);
  assert.ok(present(await admin(analytics, 'progression_lookups')));
  const scope = { mine_id: mine, borehole_id: empty.id };
  const current = await get();
  assert.equal(Number(current.profile_depth_m), 220.5);
  assert.equal(current.profile_completion_date_fa, '1403/01/03');
  assert.equal(Number(current.collar_y), 0);
  assert.equal(current.daily_report_summary.latest_end_depth, 215.7, 'Latest uses time order, even when an earlier shift was entered later');
  assert.equal(current.daily_report_summary.report_count, 2);
  assert.equal((await admin(analytics, 'borehole_progression', scope)).data.summary.latest_end_depth, 215.7);
  const dashboard = (await admin(analytics, 'dashboard', scope)).data;
  assert.equal(Number(dashboard.boreholes[0].latest_end_depth), 215.7);
  assert.equal(dashboard.summary.rig_hours, null);
  assert.equal(dashboard.summary.meters_per_rig_hour, null);
  assert.equal(dashboard.rigs[0].meters_per_rig_hour, null);
  assert.equal((await get(reader)).daily_report_summary, null, 'Profile read grants no access to report figures');

  assert.equal((await admin(registry, 'update', { id: empty.id, lock_version: 2, ...profile, mine_id: otherMine }, 409)).details.mine_id, 'locked_by_report');
  const revised = await admin(reports, 'update', { id: firstLinked.id, lock_version: 1, ...report, drill_end_depth: 217, rig_hours: '4432.50' });
  const preserved = (await admin(reports, 'get', { id: firstLinked.id })).data;
  assert.equal(Number(preserved.rig_hours), 4432.5);
  assert.deepEqual([Number(preserved.pq_start_depth), Number(preserved.pq_end_depth)], [200.25, 205.5]);
  const cleared = await admin(reports, 'update', { id: firstLinked.id, lock_version: revised.lock_version, ...report, drill_end_depth: 217, has_pq: '0' });
  const withoutPq = (await admin(reports, 'get', { id: firstLinked.id })).data;
  assert.deepEqual([Number(withoutPq.has_pq), withoutPq.pq_start_depth, withoutPq.pq_end_depth], [0, null, null]);
  const afterReport = await get();
  assert.equal(afterReport.daily_report_summary.latest_end_depth, 217);
  assert.equal(afterReport.profile_completion_date_fa, '1403/01/03');
  assert.equal(Number(afterReport.profile_depth_m), 220.5);

  const inactive = await admin(registry, 'update', { id: empty.id, lock_version: 2, ...profile, status: 'inactive' });
  assert.ok(!present(await admin(reports, 'lookups')));
  await admin(reports, 'create', report, 422);
  assert.ok(present(await admin(analytics, 'progression_lookups')));
  await admin(reports, 'delete', { id: firstLinked.id, lock_version: cleared.lock_version });
  assert.equal((await get()).daily_report_summary.latest_end_depth, 211);
  await admin(reports, 'update', { ...report, id: earlier.id, lock_version: 1, borehole_id: other.id });
  assert.equal((await get()).daily_report_summary.report_count, 0);
  assert.ok(!present(await admin(analytics, 'progression_lookups')));
  assert.equal((await admin(registry, 'update', { id: empty.id, lock_version: inactive.lock_version, ...profile, mine_id: otherMine }, 409)).details.mine_id, 'locked_by_report');
  assert.equal(Number((await admin(registry, 'get', { id: other.id })).data.mine_locked), 1, 'Reassigned report locks the new owner as well');
  assert.equal((await admin('emcore_audit_log_api', 'list', { module_key: 'boreholes' })).data.filter((row) => String(row.entity_id) === String(empty.id)).length, 3);

  const sortPrefix = 'Sort-' + boreholeCode;
  await admin(registry, 'create', { mine_id: otherMine, borehole_code: sortPrefix + '-exclude' }, 201);
  for (let i = 54; i >= 0; i--) {
    await admin(registry, 'create', { mine_id: mine, borehole_code: sortPrefix + '-' + String(i).padStart(2, '0') }, 201);
  }
  const search = { mine_id: mine, search: sortPrefix, sort: 'code' };
  const ascending = await admin(registry, 'list', search);
  const secondPage = await admin(registry, 'list', { ...search, page: 2 });
  const descending = await admin(registry, 'list', { ...search, direction: 'desc' });
  assert.equal(ascending.meta.total, 55);
  assert.equal(ascending.data[0].borehole_code, sortPrefix + '-00');
  assert.equal(secondPage.data[0].borehole_code, sortPrefix + '-50');
  assert.equal(descending.data[0].borehole_code, sortPrefix + '-54');
  await admin(registry, 'list', { sort: 'unrecognized' }, 422);
  await admin(registry, 'list', { direction: 'no' }, 422);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGOYftIWghjgLABi/AmvyRcZSAAAAABJRU5ErkJggg==', 'base64');
  const withPhotos = { ...report, borehole_id: other.id, operation_description: 'images-' + boreholeCode };
  const bad = [ ['one.png', png], ['broken.png', png.subarray(0, png.length - 7)] ];
  await admin(reports, 'create', withPhotos, 422, true, bad);
  assert.equal((await admin(reports, 'list', { search: withPhotos.operation_description })).pagination.total, 0);
  await admin(reports, 'create', { ...withPhotos, image_count: 2 }, 422, true, [['one.png', png]]);
  const photoReport = await admin(reports, 'create', withPhotos, 201, true, [['one.png', png], ['دو.png', png]]);
  const getPhotos = async () => (await admin(reports, 'get', { id: photoReport.id })).data.images;
  const beforeImages = await getPhotos();
  assert.deepEqual(beforeImages.map((row) => row.original_filename), ['one.png', 'دو.png']);
  const image = { id: photoReport.id, file_id: beforeImages[0].id };
  const preview = await admin(reports, 'image_preview', image);
  assert.deepEqual(preview.bytes, png);
  assert.equal(preview.headers.get('content-type'), 'image/png');
  assert.match((await admin(reports, 'image_download', image)).headers.get('content-disposition'), /^attachment;/);
  await reader(reports, 'image_preview', image, 403);
  await anonymous(reports, 'image_download', image, 401);
  await admin(reports, 'image_preview', { ...image, id: earlier.id }, 404);
  const updateImages = { ...withPhotos, id: photoReport.id, lock_version: 1, remove_image_ids_json: JSON.stringify([image.file_id]) };
  await admin(reports, 'update', updateImages, 422, true, bad);
  assert.deepEqual(await getPhotos(), beforeImages);
  const photoUpdated = await admin(reports, 'update', updateImages, 200, true, [['three.png', png]]);
  assert.deepEqual((await getPhotos()).map((row) => row.original_filename), ['دو.png', 'three.png']);
  await admin(reports, 'image_preview', image, 404);
  const audit = (await admin('emcore_audit_log_api', 'list', { module_key: 'drilling_daily_reports' })).data
    .find((item) => String(item.entity_id) === String(photoReport.id) && item.action === 'update');
  const snapshot = (await admin('emcore_audit_log_api', 'get', { id: audit.id })).data;
  assert.equal(snapshot.before_data.images[0].original_filename, 'one.png');
  assert.equal(snapshot.after_data.images[1].original_filename, 'three.png');
  const retainedImage = (await getPhotos())[0].id;
  await admin(reports, 'delete', { id: photoReport.id, lock_version: photoUpdated.lock_version });
  await admin(reports, 'image_preview', { id: photoReport.id, file_id: retainedImage }, 404);

  const personnel = 'emcore_drilling_personnel';
  const existingPerson = { person_id: 43, first_name: 'پرهام', last_name: 'بيرون فهرست' };
  await anonymous(personnel, 'list', {}, 401);
  await reader(personnel, 'list', {}, 403);
  await admin(personnel, 'list');
  await admin(personnel, 'add_existing', existingPerson, 403, false);
  const hasPerson = async (id) => (await admin(reports, 'lookups')).data.persons.some((row) => Number(row.id) === id);
  assert.equal(await hasPerson(43), false);
  await admin(personnel, 'add_existing', { ...existingPerson, last_name: 'شخص دیگر' }, 404);
  const newPerson = { first_name: 'آزمون حفاری', last_name: boreholeCode };
  const createdPerson = await admin(personnel, 'create', newPerson, 201);
  await admin(personnel, 'create', newPerson, 409);
  assert.ok(await hasPerson(createdPerson.person_id));
  await admin(personnel, 'add_existing', { first_name: existingPerson.first_name, last_name: existingPerson.last_name });
  assert.ok(await hasPerson(43));
  const assignment = { person_id: 43, role_key: 'worker', worker_name_snapshot: 'پرهام بیرون‌فهرست', worked_hours: 12 };
  const staffed = { ...report, borehole_id: other.id, crew_json: JSON.stringify([assignment]) };
  const staffedReport = await admin(reports, 'create', staffed, 201);
  const personReport = async () => (await admin(reports, 'get', { id: staffedReport.id })).data;
  const recordedCrew = (await personReport()).crew[0];
  await admin(personnel, 'remove', { person_id: 43 });
  await admin(personnel, 'remove', { person_id: 43 });
  assert.equal(await hasPerson(43), false);
  assert.ok((await admin(personnel, 'list')).data.find((row) => Number(row.person_id) === 43).removed_at);
  await admin(reports, 'create', staffed, 422);
  const updatedCrew = { ...assignment, id: recordedCrew.id };
  await admin(reports, 'update', { ...staffed, id: staffedReport.id, lock_version: 1, crew_json: JSON.stringify([updatedCrew]) });
  assert.equal(Number((await personReport()).crew[0].person_id), 43);
  await admin(personnel, 'restore', { person_id: 43 });
  assert.ok(await hasPerson(43));
  await admin(personnel, 'remove', { person_id: 43 });
  const rosterAudit = (await admin('emcore_audit_log_api', 'list', { module_key: 'drilling_personnel' })).data;
  assert.deepEqual(rosterAudit.filter((row) => Number(row.entity_id) === 43).slice(0, 4).map((row) => row.action),
    ['delete', 'update', 'delete', 'create']);
  console.log('Borehole, drilling report images, and drilling personnel integration checks passed.');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
