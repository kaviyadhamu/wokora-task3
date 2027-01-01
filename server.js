// Brew Board: vote for your favourite coffees. Counts update without reloading, and a leaderboard
// shows the top picks. Start it with "npm run dev", then open http://localhost:3000

const path = require('node:path');
const express = require('express');
const { createStore } = require('./store');

const app = express();
const PORT = process.env.PORT || 3000;
const coffees = createStore(path.join(__dirname, 'data', 'coffees.json'), require('./data/coffees.seed.json'));
const votes = createStore(path.join(__dirname, 'data', 'votes.json'), []);   // who voted for what

// Each browser makes up a random voter id and sends it in this header with every request.
const VOTER_ID = /^[A-Za-z0-9-]{8,64}$/;

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// The voter id from the request, or null when it is missing or odd-looking.
function voterOf(req) {
  const id = req.get('X-Voter-Id') || '';
  return VOTER_ID.test(id) ? id : null;
}

// GET /api/coffees: every coffee with its vote count, and myVote: true for the ones this voter
// has voted for (done).
app.get('/api/coffees', (req, res) => {
  const voter = voterOf(req);
  const mine = new Set(votes.all().filter((v) => v.voterId === voter).map((v) => v.coffeeId));
  res.json(coffees.all().map((c) => ({ ...c, myVote: mine.has(c.id) })));
});

// POST /api/coffees/:id/vote: one vote from this voter for this coffee.
app.post('/api/coffees/:id/vote', (req, res) => {
  // Everything here is synchronous (no await), so two votes can never read the same old count.
  const voterId = voterOf(req);
  if (!voterId) return res.status(400).json({ error: 'Missing or invalid X-Voter-Id header.' });

  const list = coffees.all();
  const coffee = list.find((c) => c.id === Number(req.params.id));
  if (!coffee) return res.status(404).json({ error: 'There is no coffee with that id.' });

  const allVotes = votes.all();
  if (allVotes.some((v) => v.coffeeId === coffee.id && v.voterId === voterId)) {
    return res.status(409).json({ error: 'You have already voted for this coffee.', votes: coffee.votes });
  }

  coffee.votes += 1;
  coffees.save(list);
  allVotes.push({ coffeeId: coffee.id, voterId, at: new Date().toISOString() });
  votes.save(allVotes);
  res.json({ id: coffee.id, votes: coffee.votes, myVote: true });
});

// GET /api/leaderboard?limit=5: the most-voted coffees.
app.get('/api/leaderboard', (req, res) => {
  const limit = req.query.limit === undefined ? 5 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 12) {
    return res.status(400).json({ error: 'limit must be a whole number from 1 to 12.' });
  }

  // Most votes first; equal votes go A to Z. Coffees with equal votes share a rank (1, 2, 2, 4).
  const sorted = coffees.all().sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
  let rank = 0;
  const ranked = sorted.map((c, i) => {
    if (i === 0 || c.votes < sorted[i - 1].votes) rank = i + 1;
    return { rank, id: c.id, name: c.name, votes: c.votes };
  });
  res.json(ranked.slice(0, limit));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'There is no API route at this address.' });
});

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
});

app.listen(PORT, () => {
  console.log(`Brew Board is running at http://localhost:${PORT}`);
});
