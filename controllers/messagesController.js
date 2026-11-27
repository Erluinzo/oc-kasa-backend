const { listConversations: listForUser, getConversation: getForUser, sendMessage } = require('../services/messagesService');

function statusFromError(e) {
  if (e && e.status) return e.status;
  return 500;
}

async function listConversations(req, res) {
  const db = req.app.locals.db;
  try {
    res.json(await listForUser(db, req.user && req.user.id));
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

async function getConversation(req, res) {
  const db = req.app.locals.db;
  try {
    res.json(await getForUser(db, req.user && req.user.id, req.params.userId));
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

async function send(req, res) {
  const db = req.app.locals.db;
  try {
    const message = await sendMessage(db, req.user && req.user.id, req.params.userId, (req.body || {}).content);
    res.status(201).json(message);
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

module.exports = { listConversations, getConversation, send };
