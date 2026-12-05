const path = require('path');
const fs = require('fs');

// Image types kept, with the file end used to save them (no SVG: it can hold a script)
const IMAGE_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
};

// Image type read from the first bytes of a file (the type sent by the client can be anything)
function realType(head) {
  const s = head.toString('latin1');
  if (s.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (s.startsWith('GIF8')) return 'image/gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.slice(4, 8) === 'ftyp') {
    // Main brand avif, or a general image brand (mif1, msf1) with avif in the compatible brands
    // (4 letters each, after the 4-byte version, until the end of the "ftyp" box)
    const brand = s.slice(8, 12);
    const brands = s.slice(16, head.readUInt32BE(0)).match(/[^]{4}/g) || [];
    if (['avif', 'avis'].includes(brand) || (['mif1', 'msf1'].includes(brand) && brands.includes('avif'))) return 'image/avif';
  }
  return null;
}

async function uploadImage(req, res) {
  let multer;
  try {
    multer = require('multer');
  } catch (e) {
    return res.status(500).json({ error: 'Upload not available: missing dependency (multer)' });
  }
  const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
  try { fs.mkdirSync(uploadDir, { recursive: true }); } catch (_) {}

  const storage = multer.diskStorage({
    destination: function (req, file, cb) { cb(null, uploadDir); },
    filename: function (req, file, cb) {
      // The file end comes from the checked type, not from the name sent by the client
      const ext = IMAGE_TYPES[file.mimetype];
      const base = Date.now() + '-' + Math.random().toString(16).slice(2, 10);
      cb(null, base + ext);
    }
  });
  const fileFilter = function (req, file, cb) {
    if (file && Object.hasOwn(IMAGE_TYPES, file.mimetype)) return cb(null, true);
    cb(new Error('Only JPEG, PNG, WebP, AVIF or GIF images are allowed'));
  };
  // One image of 10 MB at most and a few short text fields (purpose, property_id)
  const limits = { fileSize: 10 * 1024 * 1024, files: 1, fields: 5, fieldSize: 1024 };
  const upload = multer({ storage, fileFilter, limits }).single('file');

  upload(req, res, async function (err) {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'file is required (field name "file")' });

    // The first bytes must give the same type as the client, else the file is removed
    try {
      const file = await fs.promises.open(req.file.path, 'r');
      // 64 bytes: enough for the AVIF brands
      const { buffer } = await file.read(Buffer.alloc(64), 0, 64, 0);
      await file.close();
      if (realType(buffer) !== req.file.mimetype) {
        await fs.promises.unlink(req.file.path);
        return res.status(400).json({ error: 'Only JPEG, PNG, WebP, AVIF or GIF images are allowed' });
      }
    } catch (e) {
      // The file could not be checked: it is not kept
      console.error(e);
      await fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(500).json({ error: 'Upload check failed' });
    }

    // Optional metadata to clarify the intent of this image
    const purpose = (req.body && String(req.body.purpose || '').toLowerCase()) || null; // property-cover | property-picture | user-picture | other
    const propertyId = req.body && req.body.property_id ? String(req.body.property_id) : null;

    // If a property_id is provided, ensure it exists (for better UX)
    if (propertyId) {
      try {
        const db = req.app.locals.db;
        const p = await db.getAsync('SELECT id FROM properties WHERE id = ?', [propertyId]);
        if (!p) return res.status(404).json({ error: 'Property not found for provided property_id' });
      } catch (e) {
        return res.status(500).json({ error: 'Validation failed: ' + e.message });
      }
    }

    // Build a simple guidance message for the client
    const publicUrl = '/uploads/' + req.file.filename;
    // Unused uploads are deleted after 1 hour (removeUnusedImages)
    let instructions = 'Upload successful. Use the returned URL within 1 hour.';
    if (purpose === 'property-cover') {
      instructions = propertyId
        ? `Set as cover within 1 hour: PATCH /api/properties/${propertyId} with { "cover": "${publicUrl}" }`
        : 'Set as cover of a property within 1 hour by PATCH /api/properties/{id} with { "cover": "<url>" }';
    } else if (purpose === 'property-picture') {
      instructions = propertyId
        ? 'Add to gallery when creating/updating property data within 1 hour. Currently, pictures are provided when creating a property: include the URL in the pictures array.'
        : 'Include the URL in the "pictures" array when creating a property, within 1 hour.';
    } else if (purpose === 'user-picture') {
      const userId = req.user && req.user.id ? String(req.user.id) : '{yourUserId}';
      instructions = `Set as user picture within 1 hour: PATCH /api/users/${userId} with { "picture": "${publicUrl}" } (self or admin)`;
    }

    res.status(201).json({
      url: publicUrl,
      filename: req.file.filename,
      size: req.file.size,
      mimetype: req.file.mimetype,
      purpose: purpose,
      property_id: propertyId || undefined,
      instructions
    });
  });
}

async function deleteImages(req, res) {
  const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
  try { fs.mkdirSync(uploadDir, { recursive: true }); } catch (_) {}

  function toFilename(item) {
    if (!item) return null;
    const s = String(item);
    // Accept either "/uploads/filename.jpg" or just "filename.jpg"
    const base = s.includes('/uploads/') ? s.split('/uploads/').pop() : path.basename(s);
    // Reject path traversal
    if (base.includes('..') || base.includes('/') || base.includes('\\')) return null;
    return base;
  }

  let inputs = [];
  if (req.body && Array.isArray(req.body.filenames)) inputs = inputs.concat(req.body.filenames);
  if (req.body && Array.isArray(req.body.urls)) inputs = inputs.concat(req.body.urls);
  if (req.body && typeof req.body.filename === 'string') inputs.push(req.body.filename);
  if (req.body && typeof req.body.url === 'string') inputs.push(req.body.url);
  // Also support comma-separated query ?filenames=a.jpg,b.png
  if (typeof req.query.filenames === 'string') inputs = inputs.concat(req.query.filenames.split(','));
  if (typeof req.query.filename === 'string') inputs.push(req.query.filename);
  if (typeof req.query.urls === 'string') inputs = inputs.concat(req.query.urls.split(','));
  if (typeof req.query.url === 'string') inputs.push(req.query.url);

  const set = new Set(inputs.map(toFilename).filter(Boolean));
  if (set.size === 0) {
    return res.status(400).json({ error: 'Provide filename(s) or url(s) to delete (filenames[], urls[], filename, url, or query params).' });
  }

  const filenames = Array.from(set);
  const results = [];
  const deleted = [];
  const not_found = [];
  const errors = [];

  const db = req.app.locals.db;
  for (const name of filenames) {
    const full = path.join(uploadDir, name);
    try {
      if (!fs.existsSync(full)) {
        not_found.push(name);
        results.push({ filename: name, status: 'not_found' });
        continue;
      }
      // Unlink file
      fs.unlinkSync(full);
      deleted.push(name);
      results.push({ filename: name, status: 'deleted' });

      const url = '/uploads/' + name;
      // Clean references in DB (best-effort)
      try {
        await db.runAsync('DELETE FROM property_pictures WHERE url = ?', [url]);
      } catch (_) {}
      try {
        await db.runAsync('UPDATE properties SET cover = NULL WHERE cover = ?', [url]);
      } catch (_) {}
      try {
        await db.runAsync('UPDATE users SET picture = NULL WHERE picture = ?', [url]);
      } catch (_) {}
    } catch (e) {
      errors.push({ filename: name, error: e.message });
      results.push({ filename: name, status: 'error', error: e.message });
    }
  }

  const status = errors.length === 0 ? 200 : (deleted.length > 0 ? 207 : 400); // 207 Multi-Status when partial
  return res.status(status).json({ ok: errors.length === 0, deleted, not_found, errors, results });
}

// Deletes the uploaded images that no property and no user uses (a form that failed after its
// uploads, a replaced profile photo). Only files older than 1 hour: a form being sent uploads
// its images first and uses them a moment later
async function removeUnusedImages(db) {
  const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
  try {
    const rows = await db.allAsync(
      'SELECT cover AS url FROM properties UNION SELECT url FROM property_pictures UNION SELECT picture FROM users'
    );
    // Compared by file name (the part after the last "/uploads/"): a full address
    // ("https://site/uploads/x.jpg") also uses the file
    const used = new Set(rows.map(r => String(r.url).split('/uploads/').pop()));
    let count = 0;
    for (const name of await fs.promises.readdir(uploadDir)) {
      if (name === '.gitkeep' || used.has(name)) continue;
      const full = path.join(uploadDir, name);
      const { mtimeMs } = await fs.promises.stat(full);
      if (Date.now() - mtimeMs < 60 * 60 * 1000) continue;
      await fs.promises.unlink(full);
      count++;
    }
    console.log(`Unused uploads deleted: ${count}`);
  } catch (e) {
    console.error(e);
  }
}

module.exports = { IMAGE_TYPES, uploadImage, deleteImages, removeUnusedImages };
