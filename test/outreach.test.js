const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { compileFunction } = require('node:vm');
const metrics = require('../lib/emailMetrics');

// Register the exact route callbacks offline. No database, mailbox or HTTP listener.
function routes(name, models = {}) {
  const handlers = {};
  const auth = () => {};
  const router = {};
  for (const verb of ['get', 'post', 'put']) {
    router[verb] = (path, ...callbacks) => { handlers[verb + ' ' + path] = callbacks; };
  }
  const dependencies = {
    express: { Router: () => router },
    '../middleware/auth': { authenticateToken: auth },
    '../lib/emailMetrics': metrics,
    '../models/Campaign': models.Campaign,
    '../models/Email': models.Email
  };
  const source = readFileSync(require.resolve('../routes/' + name), 'utf8');
  compileFunction(source, ['require', 'module'])(id => {
    assert.ok(Object.hasOwn(dependencies, id), 'Unexpected dependency ' + id);
    return dependencies[id];
  }, {});

  return async (key, body = {}) => {
    const [middleware, handler] = handlers[key];
    assert.equal(middleware, auth);
    const req = { body, userId: 'owner', params: { id: 'id', campaignId: 'campaign' } };
    const res = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(value) { this.value = value; }
    };
    await handler(req, res);
    return res;
  };
}

test('unavailable research reports no invented facts or false success', async () => {
  const invoke = routes('research');
  for (const path of ['company', 'person', 'milestones', 'bulk']) {
    const res = await invoke('post /' + path, { companyName: 'Example', companies: [{}] });
    assert.equal(res.code, 501);
    assert.equal(res.value.verified, false);
    assert.equal(res.value.success, false);
    assert.equal(res.value.data, undefined);
  }
});

test('launch and test never change state or claim a send', async () => {
  const draft = Object.freeze({ userId: 'owner', status: 'draft' });
  const invoke = routes('campaigns', { Campaign: { findById: () => draft } });
  const launch = await invoke('post /:id/launch');
  assert.equal(launch.code, 409);
  assert.equal(launch.value.sent, false);
  assert.equal(launch.value.queued, false);
  const trial = await routes('emails')('post /test');
  assert.equal(trial.code, 409);
  assert.equal(trial.value.success, false);
  assert.equal(trial.value.sent, false);
});

test('editing planning fields leaves status, owner and send counters untouched', async () => {
  const draft = { userId: 'owner', status: 'draft', sentCount: 0, save() {} };
  const invoke = routes('campaigns', { Campaign: { findById: () => draft } });
  const result = await invoke('put /:id', { name: 'New', status: 'active', userId: 'other', sentCount: 8 });
  assert.equal(result.code, 200);
  assert.equal(draft.name, 'New');
  assert.equal(draft.status, 'draft');
  assert.equal(draft.sentCount, 0);
  assert.equal(draft.userId, 'owner');
});

test('zero recorded sends yields undefined rates and no manufactured delivery events', () => {
  for (const records of [[], [{ opened: true, replied: true }], [{ sentAt: new Date(NaN) }]]) {
    const m = metrics.emailMetrics(records);
    assert.equal(m.sent, 0);
    assert.equal(m.delivered, null);
    assert.equal(m.openRate, null);
    assert.equal(m.replyRate, null);
    assert.equal(m.clickRate, null);
    assert.equal(m.replied, 0);
  }
});

test('all dashboards agree on denominators and distinguish failures, bounces and drafts', async () => {
  const sentAt = new Date();
  const rows = [
    { status: 'pending', clicked: true, replied: true },
    { status: 'failed', sentAt, replied: true },
    { status: 'bounced', sentAt },
    { sentAt, opened: true, replied: true }
  ];
  const models = {
    Campaign: { find: () => ({ then: resolve => resolve([{ _id: 'campaign' }]), sort: () => [{ _id: 'campaign' }] }) },
    Email: { find(query) {
      assert.equal(query.userId, 'owner');
      if (query.campaignId) assert.equal(query.campaignId, 'campaign');
      return { then: resolve => resolve(rows), sort: () => rows };
    } }
  };
  const analytics = routes('analytics', models);
  const summary = (await analytics('get /summary')).value;
  const campaign = (await analytics('get /campaigns')).value[0];
  const detail = (await routes('emails', models)('get /analytics/:campaignId')).value;
  const timeline = (await analytics('get /timeline/:campaignId')).value;
  assert.deepEqual(timeline.map(r => r.status), ['pending', 'failed', 'bounced', 'replied']);
  assert.equal(detail.sent, 2);
  assert.equal(detail.bounced, 1);
  assert.equal(detail.failed, 1);
  assert.equal(detail.pending, 1);
  assert.equal(detail.clicked, 0);
  assert.equal(detail.replyRate, '50.00');
  assert.equal(campaign.replyRate, detail.replyRate);
  assert.equal(summary.overallReplyRate, detail.replyRate);
  assert.equal(summary.totalDelivered, null);
});

test('manual reply requires an authenticated, owned, previously sent message', async () => {
  let record;
  let writes = 0;
  const invoke = routes('emails', { Email: { findOne(query) {
    assert.deepEqual(query, { _id: 'id', userId: 'owner' });
    return record;
  } } });
  const body = { senderEmail: 'tester@example.invalid', body: 'Synthetic reply' };
  assert.equal((await invoke('post /:id/reply', body)).code, 404);
  record = { save() { writes++; } };
  assert.equal((await invoke('post /:id/reply', body)).code, 409);
  record.sentAt = new Date();
  assert.equal((await invoke('post /:id/reply', {})).code, 400);
  assert.equal(writes, 0);
  assert.equal((await invoke('post /:id/reply', body)).value.humanVerified, false);
  assert.equal(writes, 1);
});
