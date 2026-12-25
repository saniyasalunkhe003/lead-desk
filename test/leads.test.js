import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { openDb } from '../server/db.js';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});
test('migration copies old note body into content', () => {
  const db = openDb(':memory:');

  const migrationsDir = join(
    dirname(fileURLToPath(import.meta.url)),
    '../server/migrations'
  );

  const migration1 = readFileSync(join(migrationsDir, '001_init.sql'), 'utf8');
  const migration2 = readFileSync(join(migrationsDir, '002_notes.sql'), 'utf8');
  const migration3 = readFileSync(join(migrationsDir, '003_notes_content.sql'), 'utf8');

  // Apply old migrations first
  db.exec(migration1);
  db.exec(migration2);

  // Insert old note data
  db.prepare(`
    INSERT INTO users (id, name, email, role, team)
    VALUES (1, 'Test User', 'test@example.com', 'admin', 'sales')
  `).run();

  db.prepare(`
    INSERT INTO leads (id, name, email, message)
    VALUES (1, 'Test Lead', 'lead@example.com', 'Hello')
  `).run();

  db.prepare(`
    INSERT INTO notes (lead_id, author_id, body)
    VALUES (1, 1, 'My old note')
  `).run();

  // Apply new migration
  db.exec(migration3);

  const note = db.prepare(
    'SELECT body, content FROM notes WHERE lead_id = 1'
  ).get();

  assert.equal(note.content, 'My old note');

  db.close();
});