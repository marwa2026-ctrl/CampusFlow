'use strict';

const { MongoClient } = require('mongodb');

/* ---------------------------------------------------------------- collections */

const COLLECTIONS = [
  'students',
  'courses',
  'teachers',
  'timetable',
  'attendance',
  'assignments',
  'submissions',
  'exams',
  'grades',
  'materials',
  'notifications',
  'messages',
  'complaints',
  'scholarships',
  'study-planner',
  'certificates',
  'meetings',
  'recordings'
];

// `study-planner` stores a single object ({ tasks, sessions, goals }).
const SINGLE_DOC = new Set(['study-planner']);

/* ---------------------------------------------------------------- state */

const cache = new Map();
const pendingWrites = [];

let client = null;
let mongoDb = null;
let connected = false;

/* ---------------------------------------------------------------- connect / disconnect */

async function connect(uri, dbName) {
  client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 12000,
    connectTimeoutMS: 12000
  });

  await client.connect();
  mongoDb = client.db(dbName);
  connected = true;

  for (const name of COLLECTIONS) {
    try {
      if (SINGLE_DOC.has(name)) {
        const doc = await mongoDb.collection(name).findOne({});
        cache.set(name, doc ? stripMongoFields(doc) : {});
      } else {
        const docs = await mongoDb.collection(name).find({}).toArray();
        cache.set(name, docs.map(stripMongoFields));
      }
    } catch (err) {
      console.warn(`[db] could not load "${name}" (starting empty):`, err.message);
      cache.set(name, SINGLE_DOC.has(name) ? {} : []);
    }
  }

  console.log(`[db] connected to MongoDB · database "${dbName}" · ${COLLECTIONS.length} collections loaded`);
  return mongoDb;
}

async function disconnect() {
  if (pendingWrites.length) {
    console.log(`[db] flushing ${pendingWrites.length} pending writes before shutdown...`);
    await Promise.allSettled(pendingWrites.slice());
  }
  if (client) {
    await client.close();
    client = null;
    connected = false;
    console.log('[db] disconnected');
  }
}

function isConnected() {
  return connected;
}

/* ---------------------------------------------------------------- helpers */

function stripMongoFields(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return rest;
}

function slug(name) {
  return name.replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || 'rec';
}

function id(name) {
  return `${slug(name)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/* ---------------------------------------------------------------- synchronous reads (from cache) */

function read(name, fallback = []) {
  if (cache.has(name)) return cache.get(name);
  const initial = SINGLE_DOC.has(name) ? {} : fallback;
  cache.set(name, initial);
  return initial;
}

function all(name) {
  const rows = read(name, []);
  return Array.isArray(rows) ? rows : [];
}

function find(name, predicate) {
  return all(name).find(predicate) || null;
}

function filter(name, predicate) {
  return all(name).filter(predicate);
}

/* ---------------------------------------------------------------- queued MongoDB writes */

function enqueue(fn) {
  const promise = Promise.resolve()
    .then(fn)
    .catch((err) => console.error('[db] mongo write failed:', err.message));

  pendingWrites.push(promise);

  if (pendingWrites.length > 50) pendingWrites.splice(0, pendingWrites.length - 50);
  return promise;
}

function persistReplace(name, data) {
  enqueue(async () => {
    const collection = mongoDb.collection(name);
    await collection.deleteMany({});

    if (SINGLE_DOC.has(name)) {
      if (data && typeof data === 'object' && Object.keys(data).length) {
        await collection.insertOne({ ...data });
      }
      return;
    }

    if (Array.isArray(data) && data.length) {
      await collection.insertMany(data.map((d) => ({ ...d })));
    }
  });
}

function persistInsert(name, record) {
  enqueue(async () => {
    await mongoDb.collection(name).insertOne({ ...record });
  });
}

function persistUpdate(name, recordId, patch) {
  enqueue(async () => {
    await mongoDb.collection(name).updateOne({ id: recordId }, { $set: patch });
  });
}

function persistDelete(name, recordId) {
  enqueue(async () => {
    await mongoDb.collection(name).deleteOne({ id: recordId });
  });
}

/* ---------------------------------------------------------------- public writes */

function write(name, data) {
  cache.set(name, data);
  if (connected) persistReplace(name, data);
}

function insert(name, record) {
  const rows = all(name);
  const row = {
    ...record,
    id: record.id || id(name),
    createdAt: record.createdAt || new Date().toISOString()
  };

  rows.push(row);
  cache.set(name, rows);

  if (connected) persistInsert(name, row);
  return row;
}

function update(name, recordId, patch) {
  const rows = all(name);
  const index = rows.findIndex((r) => r.id === recordId);
  if (index === -1) return null;

  const updated = {
    ...rows[index],
    ...patch,
    updatedAt: new Date().toISOString()
  };

  rows[index] = updated;
  cache.set(name, rows);

  if (connected) persistUpdate(name, recordId, patch);
  return updated;
}

function remove(name, recordId) {
  const rows = all(name);
  const index = rows.findIndex((r) => r.id === recordId);
  if (index === -1) return false;

  rows.splice(index, 1);
  cache.set(name, rows);

  if (connected) persistDelete(name, recordId);
  return true;
}

/* ---------------------------------------------------------------- exports */

module.exports = {
  connect,
  disconnect,
  isConnected,
  read,
  write,
  all,
  find,
  filter,
  insert,
  update,
  remove,
  id,
  COLLECTIONS
};