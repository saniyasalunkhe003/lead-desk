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
