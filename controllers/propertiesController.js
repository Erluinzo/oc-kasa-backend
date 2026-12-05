const path = require('path');
const fs = require('fs');
const {
  listProperties,
  getPropertyDetails,
  createProperty,
  updateProperty,
  deleteProperty,
} = require('../services/propertiesService');
const { IMAGE_TYPES } = require('./uploadsController');

const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads');

// An image sent to this API (POST /api/uploads/image): "/uploads/<file name>" of an image file
// that exists (so not "/uploads/.gitkeep")
function isUpload(url) {
  if (typeof url !== 'string' || !/^\/uploads\/[\w.-]+$/.test(url)) return false;
  if (!Object.values(IMAGE_TYPES).includes(path.extname(url))) return false;
  const stat = fs.statSync(path.join(UPLOAD_DIR, url.slice('/uploads/'.length)), { throwIfNoEntry: false });
  return Boolean(stat && stat.isFile());
}

// Limits of the Kasa add form (Kasa front: app/ajouter-logement/fields.ts), checked again here
// for the non-admin users. Returns the error text, or null when the property is right
function checkNewProperty(payload) {
  const text = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
  const texts = (value, max) => value === undefined || (Array.isArray(value) && value.every(v => text(v, max)));
  const price = payload.price_per_night;
  if (!text(payload.title, 100)) return 'title is required (100 characters max)';
  if (!text(payload.description, 2000)) return 'description is required (2000 characters max)';
  // 100 + the postal code the form adds: "Paris 17e (75017)"
  if (!text(payload.location, 108)) return 'location is required (108 characters max)';
  if (!Number.isInteger(price) || price < 1 || price > 10000) return 'price_per_night must be a whole number from 1 to 10000';
  // the 9 tags of the form + 20 written by the user
  if (!texts(payload.tags, 30) || (payload.tags || []).length > 29) return 'tags must be a list of 29 texts at most (30 characters max each)';
  if (!texts(payload.equipments, 50)) return 'equipments must be a list of texts (50 characters max each)';
  // the cover + 20 photos (each address is checked by isUpload)
  const { pictures = [] } = payload;
  if (!Array.isArray(pictures) || pictures.length > 21) return 'pictures must be a list of 21 addresses at most';
  return null;
}

function statusFromError(e) {
  if (e && e.status) return e.status;
  if (e && e.message && /(UNIQUE|PRIMARY KEY)/i.test(e.message)) return 409;
  return 500;
}

async function list(req, res) {
  const db = req.app.locals.db;
  try {
    const rows = await listProperties(db);
    res.json(rows);
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

async function getById(req, res) {
  const db = req.app.locals.db;
  try {
    const prop = await getPropertyDetails(db, req.params.id);
    if (!prop) return res.status(404).json({ error: 'Property not found' });
    res.json(prop);
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

async function create(req, res) {
  const db = req.app.locals.db;
  try {
    const payload = { ...(req.body || {}) };
    // Only an admin can choose the host and the id: the others add their own property
    if (req.user.role !== 'admin') {
      payload.host_id = req.user.id;
      delete payload.host;
      delete payload.id;
      const error = checkNewProperty(payload);
      if (error) return res.status(400).json({ error });
      // Their photos must be images sent to this API (POST /api/uploads/image), not links to other
      // sites. The cover is needed: the property lists show it on every card.
      if (!isUpload(payload.cover) || !(payload.pictures || []).every(isUpload)) {
        return res.status(400).json({ error: 'cover (required) and pictures must be /uploads/ addresses of images sent to this API' });
      }
    }
    const created = await createProperty(db, payload);
    res.status(201).json(created);
  } catch (e) {
    const code = statusFromError(e);
    // Map message for validation consistency
    let msg = e.message;
    // The host is the logged-in user: if the account was deleted (its token still works for a
    // while), the user must log in again
    if (req.user.role !== 'admin' && /FOREIGN KEY/i.test(msg)) {
      return res.status(401).json({ error: 'User not found, log in again' });
    }
    if (code === 409) msg = 'Property with same id already exists';
    if (msg === 'title is required') return res.status(400).json({ error: msg });
    if (msg.startsWith('host_id')) return res.status(400).json({ error: msg });
    // A server error keeps its details (SQLite) in the log, not in the answer
    if (code === 500) {
      console.error(e);
      msg = 'Server error';
    }
    res.status(code).json({ error: msg });
  }
}

async function update(req, res) {
  const db = req.app.locals.db;
  try {
    const updated = await updateProperty(db, req.params.id, req.body || {});
    res.json(updated);
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

async function remove(req, res) {
  const db = req.app.locals.db;
  try {
    await deleteProperty(db, req.params.id);
    res.status(204).end();
  } catch (e) {
    res.status(statusFromError(e)).json({ error: e.message });
  }
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
};
