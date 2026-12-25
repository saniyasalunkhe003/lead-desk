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


test('leads list uses a fixed number of database queries', async () => {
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

    // Create multiple leads with owners and notes.
    for (let i = 1; i <= 5; i++) {
      const lead = db.prepare(`
        INSERT INTO leads (name, email, message, team, owner_id)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        `Performance Lead ${i}`,
        `performance${i}@test.example`,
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
        `Note ${i}`,
        `Note ${i}`
      );
    }

    // Count database statements executed during the API request.
    const originalPrepare = db.prepare.bind(db);
    let prepareCount = 0;

    db.prepare = (sql) => {
      prepareCount++;
      return originalPrepare(sql);
    };

    const response = await request('/api/leads', {
      userId,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.length, 5);

    assert.equal(
      prepareCount,
      2,
      'Expected one user lookup and one optimized leads query'
    );

    for (const lead of response.body) {
      assert.equal(lead.owner_name, 'Sales Admin');
      assert.equal(lead.notes_count, 1);
    }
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

test('duplicate lead submission creates one lead and sends one thank-you email', async () => {
  const { db, request, close } = await startTestServer();

  try {
    const payload = {
      name: 'Duplicate Test Lead',
      email: 'duplicate@test.example',
      message: 'Testing duplicate submission',
      team: 'sales',
      submission_id: 'submission-123',
    };

    const firstResponse = await request('/api/leads', {
      method: 'POST',
      body: payload,
    });

    const secondResponse = await request('/api/leads', {
      method: 'POST',
      body: payload,
    });

    assert.equal(firstResponse.status, 201);
    assert.equal(secondResponse.status, 200);
    assert.equal(secondResponse.body.duplicate, true);
    assert.equal(secondResponse.body.id, firstResponse.body.id);

    const leadCount = db.prepare(
      'SELECT COUNT(*) AS count FROM leads WHERE submission_id = ?'
    ).get(payload.submission_id);

    const emailCount = db.prepare(`
      SELECT COUNT(*) AS count
      FROM outbox
      WHERE to_addr = ? AND subject = ?
    `).get(payload.email, 'Thanks for your enquiry');

    assert.equal(leadCount.count, 1);
    assert.equal(emailCount.count, 1);
  } finally {
    await close();
  }
});

test('notes migration copies old body values into content', () => {
  const db = openDb(':memory:');

  try {
    const migrationsDir = join(
      dirname(fileURLToPath(import.meta.url)),
      '../server/migrations'
    );

    db.exec(readFileSync(
      join(migrationsDir, '001_init.sql'),
      'utf8'
    ));

    db.exec(readFileSync(
      join(migrationsDir, '002_notes.sql'),
      'utf8'
    ));

    const user = db.prepare(`
      INSERT INTO users (name, email, role, team)
      VALUES (?, ?, ?, ?)
    `).run('Test User', 'migration@test.example', 'admin', 'sales');

    const lead = db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `).run('Test Lead', 'lead@test.example', 'Test message', 'sales');

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body)
      VALUES (?, ?, ?)
    `).run(
      Number(lead.lastInsertRowid),
      Number(user.lastInsertRowid),
      'My old note'
    );

    db.exec(readFileSync(
      join(migrationsDir, '003_notes_content.sql'),
      'utf8'
    ));

    const note = db.prepare(
      'SELECT body, content FROM notes'
    ).get();

    assert.equal(note.content, 'My old note');
  } finally {
    db.close();
  }
});
