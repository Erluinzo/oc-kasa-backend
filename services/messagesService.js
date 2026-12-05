const MAX_LENGTH = 2000;

function fail(message, status) {
  const err = new Error(message); err.status = status; return err;
}

// Checks the other user of a conversation: must exist and not be the current user.
// Only a host (at least one property) or a user already in a conversation with the current
// user can be reached: the others answer 404 like an unknown id, so nobody can list the
// names of all the members by trying every id.
async function getOtherUser(db, userId, otherId) {
  if (!userId) throw fail('authentication required', 401);
  const id = Number(otherId);
  if (!Number.isInteger(id)) throw fail('user id must be a number', 400);
  if (id === userId) throw fail('you cannot write to yourself', 400);
  const user = await db.getAsync(`
    SELECT id, name, picture FROM users
    WHERE id = ? AND (
      EXISTS (SELECT 1 FROM properties WHERE host_id = users.id)
      OR EXISTS (SELECT 1 FROM messages WHERE (sender_id = ? AND receiver_id = users.id) OR (sender_id = users.id AND receiver_id = ?))
    )
  `, [id, userId, userId]);
  if (!user) throw fail('User not found', 404);
  return user;
}

// Conversations of the user: the other person, the last message and the number of unread messages
async function listConversations(db, userId) {
  if (!userId) throw fail('authentication required', 401);
  const rows = await db.allAsync(`
    SELECT c.other_id, c.unread, u.name, u.picture, m.content, m.created_at, m.sender_id
    FROM (
      SELECT CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS other_id,
        MAX(id) AS last_id,
        SUM(CASE WHEN receiver_id = ? AND read_at IS NULL THEN 1 ELSE 0 END) AS unread
      FROM messages
      WHERE sender_id = ? OR receiver_id = ?
      GROUP BY other_id
    ) c
    JOIN messages m ON m.id = c.last_id
    JOIN users u ON u.id = c.other_id
    ORDER BY c.last_id DESC
  `, [userId, userId, userId, userId]);
  return rows.map(row => ({
    user: { id: row.other_id, name: row.name, picture: row.picture },
    last_message: { content: row.content, created_at: row.created_at, from_me: row.sender_id === userId },
    unread: row.unread,
  }));
}

// All messages between the user and another user, oldest first.
// Opening a conversation = reading it: the received messages are marked as read.
async function getConversation(db, userId, otherId) {
  const user = await getOtherUser(db, userId, otherId);
  await db.runAsync(
    'UPDATE messages SET read_at = ? WHERE sender_id = ? AND receiver_id = ? AND read_at IS NULL',
    [new Date().toISOString(), user.id, userId]
  );
  const rows = await db.allAsync(`
    SELECT id, sender_id, content, created_at, read_at
    FROM messages
    WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
    ORDER BY id
  `, [userId, user.id, user.id, userId]);
  return {
    user,
    messages: rows.map(row => ({
      id: row.id,
      content: row.content,
      created_at: row.created_at,
      from_me: row.sender_id === userId,
      read: row.read_at !== null,
    })),
  };
}

// Sends a message (1 to 2000 characters) to another user
async function sendMessage(db, userId, otherId, content) {
  const user = await getOtherUser(db, userId, otherId);
  const text = typeof content === 'string' ? content.trim() : '';
  if (!text) throw fail('content is required', 400);
  if (text.length > MAX_LENGTH) throw fail(`content must be ${MAX_LENGTH} characters or less`, 400);
  const createdAt = new Date().toISOString();
  const r = await db.runAsync(
    'INSERT INTO messages(sender_id, receiver_id, content, created_at) VALUES (?,?,?,?)',
    [userId, user.id, text, createdAt]
  );
  return { id: r.lastID, content: text, created_at: createdAt, from_me: true, read: false };
}

module.exports = {
  listConversations,
  getConversation,
  sendMessage,
};
