const { listConversations: listForUser, getConversation: getForUser, sendMessage } = require('../services/messagesService');

function statusFromError(e) {
  if (e && e.status) return e.status;
  return 500;
}

// A server error keeps its details (SQLite) in the log, not in the answer
function sendError(res, e) {
  const status = statusFromError(e);
  if (status === 500) console.error(e);
  res.status(status).json({ error: status === 500 ? 'Server error' : e.message });
}

async function listConversations(req, res) {
  const db = req.app.locals.db;
  try {
    res.json(await listForUser(db, req.user && req.user.id));
  } catch (e) {
    sendError(res, e);
  }
}

async function getConversation(req, res) {
  const db = req.app.locals.db;
  try {
    res.json(await getForUser(db, req.user && req.user.id, req.params.userId));
  } catch (e) {
    sendError(res, e);
  }
}

async function send(req, res) {
  const db = req.app.locals.db;
  try {
    const message = await sendMessage(db, req.user && req.user.id, req.params.userId, (req.body || {}).content);
    res.status(201).json(message);
  } catch (e) {
    // The other user was checked first: a deleted sender (its token still works for a while)
    // must log in again
    if (/FOREIGN KEY/i.test(e && e.message)) return res.status(401).json({ error: 'User not found, log in again' });
    sendError(res, e);
  }
}

module.exports = { listConversations, getConversation, send };
