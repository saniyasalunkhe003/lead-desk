import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { openDb } from '../server/db.js';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestWindow } from '../server/lib/digest.js';

test('daily digest includes morning and late-night leads from yesterday', async () => {
  const now = new Date('2026-12-25T09:00:00+05:30');

  const { db, request, close } = await startTestServer({
    clock: () => now,
  });

  try {
    db.prepare(`
      INSERT INTO leads (name, email, message, team, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'Morning Lead',
      'morning@test.example',
      'Need support',
      'sales',
      '2026-12-23T18:30:00.000Z'
    );

    db.prepare(`
      INSERT INTO leads (name, email, message, team, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'Late Night Lead',
      'late@test.example',
      'Need a website',
      'sales',
      '2026-12-24T18:29:00.000Z'
    );

    const response = await request('/api/internal/digest', {
      method: 'POST',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.date, '2026-12-24');
    assert.equal(response.body.count, 2);

    const email = db.prepare(
      'SELECT * FROM outbox ORDER BY rowid DESC LIMIT 1'
    ).get();

    assert.ok(email.body.includes('Morning Lead'));
    assert.ok(email.body.includes('Late Night Lead'));
  } finally {
    await close();
  }
});
test('dashboard stats count today leads from database', async () => {
  const now = new Date('2026-12-25T09:00:00+05:30');

  const { db, request, close } = await startTestServer({
    clock: () => now,
  });

  try {
    db.prepare(`
      INSERT INTO leads (name, email, message, team, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'Today Lead',
      'today@test.example',
      'Test message',
      'sales',
      '2026-12-25T03:00:00.000Z'
    );

    const response = await request('/api/stats');

    assert.equal(response.status, 200);
    assert.equal(response.body.leadsToday, 1);
  } finally {
    await close();
  }
});

test('leads list returns owner name and notes count', async () => {
  const { db, request, close } = await startTestServer();

  try {
    const userResult = db.prepare(`
      INSERT INTO users (name, email, role, team)
      VALUES (?, ?, ?, ?)
    `).run(
      'Sales Admin',
      'admin@test.example',
      'admin',
      'sales'
    );

    const userId = Number(userResult.lastInsertRowid);

    const lead = db.prepare(`
      INSERT INTO leads (name, email, message, team, owner_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      'Performance Test Lead',
      'performance@test.example',
      'Testing optimized query',
      'sales',
      userId
    );

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body, content)
      VALUES (?, ?, ?, ?)
    `).run(
      Number(lead.lastInsertRowid),
      userId,
      'First note',
      'First note'
    );

    const response = await request('/api/leads', {
      userId,
    });

    assert.equal(response.status, 200);

    const result = response.body.find(
      (item) => item.id === Number(lead.lastInsertRowid)
    );

    assert.ok(result);
    assert.equal(result.owner_name, 'Sales Admin');
    assert.equal(result.notes_count, 1);

  } finally {
    await close();
  }
});
test('sales manager can only see sales team leads', async () => {
  const { db, request, close } = await startTestServer();

  try {
    const managerResult = db.prepare(`
      INSERT INTO users (name, email, role, team)
      VALUES (?, ?, ?, ?)
    `).run(
      'Sales Manager',
      'manager@test.example',
      'manager',
      'sales'
    );

    const managerId = Number(managerResult.lastInsertRowid);

    db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `).run(
      'Sales Team Lead',
      'sales@test.example',
      'Sales enquiry',
      'sales'
    );

    db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `).run(
      'Accounts Team Lead',
      'accounts@test.example',
      'Accounts enquiry',
      'accounts'
    );

    const response = await request('/api/leads', {
      userId: managerId,
    });

    assert.equal(response.status, 200);

    const leadNames = response.body.map((lead) => lead.name);

    assert.ok(leadNames.includes('Sales Team Lead'));
    assert.ok(!leadNames.includes('Accounts Team Lead'));

  } finally {
    await close();
  }
});