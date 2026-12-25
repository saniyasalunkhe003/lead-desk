
import express from 'express';
import { runDigest } from './lib/digest.js';
import { leadScope } from './lib/access.js';

const TEAMS = ['sales', 'accounts'];

export function createApp({ db, mailer, clock = () => new Date() }) {
  const app = express();

  app.use(express.json());

  function requireUser(req, res, next) {
    const userId = Number(req.header('x-user-id'));

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const user = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId);

    if (!user) {
      return res.status(401).json({ error: 'Invalid user' });
    }

    req.user = user;
    next();
  }

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Create a new lead with duplicate submission protection.
  app.post('/api/leads', async (req, res) => {
    const {
      name,
      email,
      phone,
      message,
      team,
      submission_id,
    } = req.body ?? {};

    if (!name?.trim() || !email?.includes('@') || !message?.trim()) {
      return res.status(400).json({
        error: 'Name, a valid email and a message are required',
      });
    }

    const leadTeam = TEAMS.includes(team) ? team : 'sales';

    try {
      const result = db.prepare(`
        INSERT INTO leads (
          name, email, phone, message, team, submission_id
        )
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(submission_id) WHERE submission_id IS NOT NULL
        DO NOTHING
      `).run(
        name.trim(),
        email.trim(),
        phone ?? null,
        message.trim(),
        leadTeam,
        submission_id ?? null
      );

      // If this submission already exists, return its existing ID.
      if (result.changes === 0) {
        const existingLead = db.prepare(
          'SELECT id FROM leads WHERE submission_id = ?'
        ).get(submission_id);

        return res.status(200).json({
          id: existingLead.id,
          duplicate: true,
        });
      }

      const leadId = Number(result.lastInsertRowid);

      // Send the thank-you email only for a newly created lead.
      await mailer.send({
        to: email.trim(),
        subject: 'Thanks for your enquiry',
        body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
      });

      return res.status(201).json({ id: leadId });
    } catch (error) {
      console.error('Could not create lead:', error);
      return res.status(500).json({ error: 'Could not create lead' });
    }
  });

  // Dashboard count is calculated from the database using IST dates.
  app.get('/api/stats', (req, res) => {
    const now = clock();

    const today = new Date(
      now.getTime() + 5.5 * 60 * 60 * 1000
    ).toISOString().slice(0, 10);

    const start = new Date(
      `${today}T00:00:00+05:30`
    ).toISOString();

    const end = new Date(
      `${today}T23:59:59.999+05:30`
    ).toISOString();

    const result = db.prepare(`
      SELECT COUNT(*) AS count
      FROM leads
      WHERE created_at >= ? AND created_at <= ?
    `).get(start, end);

    res.json({ leadsToday: result.count });
  });

  // Optimized leads list: fetch owner and note count in one query.
  app.get('/api/leads', requireUser, (req, res) => {
    const scope = leadScope(req.user);

    const leads = db.prepare(`
      SELECT
        leads.*,
        users.name AS owner_name,
        COUNT(notes.id) AS notes_count
      FROM leads
      LEFT JOIN users ON users.id = leads.owner_id
      LEFT JOIN notes ON notes.lead_id = leads.id
      WHERE ${scope.where}
      GROUP BY leads.id
      ORDER BY leads.created_at DESC
    `).all(...scope.params);

    res.json(leads);
  });

  app.post('/api/internal/digest', async (req, res) => {
    try {
      const result = await runDigest(db, mailer, clock());
      res.json(result);
    } catch (error) {
      console.error('Digest failed:', error);
      res.status(500).json({ error: 'Digest failed' });
    }
  });

  app.get('/api/users', requireUser, (req, res) => {
    const users = db.prepare(`
      SELECT id, name, email, role, team
      FROM users
      ORDER BY name
    `).all();

    res.json(users);
  });

  return app;
}
