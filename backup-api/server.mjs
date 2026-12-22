import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { GridFSBucket, MongoClient } from "mongodb";

const scrypt = promisify(scryptCallback);
const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw new Error("MONGODB_URI must be configured in the backup API service environment.");

const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 12000, maxPoolSize: 12 });
await client.connect();
const db = client.db(process.env.BACKUP_DB_NAME || "pulse_gym_backup");
const tenants = db.collection("tenants");
const backups = new GridFSBucket(db, { bucketName: "backups" });
await tenants.createIndex({ email: 1 }, { unique: true });
await tenants.createIndex({ gymId: 1 }, { unique: true });
await tenants.createIndex({ tokenHash: 1 }, { unique: true, sparse: true });
await db.collection("backups.files").createIndex({ "metadata.gymId": 1, uploadDate: -1 });

const limit = 128 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const authAttempts = new Map();
const tokenDigest = token => createHash("sha256").update(token).digest("hex");
const response = (res, status, data) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(data));
};

function limited(ip) {
  const now = Date.now();
  const current = authAttempts.get(ip);
  if (!current || current.until <= now) {
    authAttempts.set(ip, { count: 1, until: now + 60000 });
    return false;
  }
  current.count++;
  return current.count > 12;
}

async function readBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error("Request is too large."), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function jsonBody(req) {
  const bytes = await readBody(req, 32 * 1024);
  try { return JSON.parse(bytes.toString("utf8")); }
  catch { throw Object.assign(new Error("Invalid JSON request."), { status: 400 }); }
}

async function passwordHash(password, salt) {
  return Buffer.from(await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
}

function newAccessToken() {
  return randomBytes(32).toString("hex");
}

async function authenticate(req) {
  const value = req.headers.authorization || "";
  if (!value.startsWith("Bearer ")) return null;
  const token = value.slice(7);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const tenant = await tenants.findOne({ tokenHash: tokenDigest(token) });
  if (!tenant) return null;
  return { tenant, token };
}

async function retainBackups(gymId) {
  const oldFiles = await db.collection("backups.files")
    .find({ "metadata.gymId": gymId }, { projection: { _id: 1 } })
    .sort({ uploadDate: -1 }).skip(30).toArray();
  for (const file of oldFiles) {
    try { await backups.delete(file._id); } catch {}
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/health") {
    try {
      await db.command({ ping: 1 });
      response(res, 200, { ok: true });
    } catch {
      response(res, 503, { ok: false });
    }
    return;
  }

  const secure = req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted;
  if (process.env.NODE_ENV === "production" && !secure) {
    response(res, 400, { error: "HTTPS is required." });
    return;
  }

  try {
    if (req.method === "POST" && ["/v1/auth/register", "/v1/auth/login"].includes(url.pathname)) {
      if (limited(req.socket.remoteAddress || "unknown")) {
        response(res, 429, { error: "Too many attempts. Try again in a minute." });
        return;
      }
      const input = await jsonBody(req);
      const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
      const password = typeof input.password === "string" ? input.password : "";
      const gymId = typeof input.gymId === "string" ? input.gymId : "";
      if (!emailPattern.test(email) || email.length > 254 || password.length < 12 || password.length > 256) {
        response(res, 400, { error: "Enter a valid email and password of at least 12 characters." });
        return;
      }

      if (url.pathname.endsWith("/register")) {
        if (!uuid.test(gymId)) {
          response(res, 400, { error: "A valid local gym ID is required." });
          return;
        }
        const salt = randomBytes(32).toString("hex");
        const hash = await passwordHash(password, salt);
        const token = newAccessToken();
        try {
          await tenants.insertOne({ gymId, email, salt, passwordHash: hash.toString("hex"), tokenHash: tokenDigest(token), createdAt: new Date() });
        } catch (error) {
          if (error?.code === 11000) {
            response(res, 409, { error: "A backup account already exists for this gym or email. Sign in to it instead." });
            return;
          }
          throw error;
        }
        response(res, 201, { token, gymId });
        return;
      }

      const tenant = await tenants.findOne({ email });
      const salt = tenant?.salt || "0".repeat(64);
      const expected = Buffer.from(tenant?.passwordHash || "0".repeat(128), "hex");
      const actual = await passwordHash(password, salt);
      const valid = expected.length === actual.length && timingSafeEqual(actual, expected) && !!tenant;
      if (!valid) {
        response(res, 401, { error: "Backup sign-in failed. Check your email and password." });
        return;
      }
      const token = newAccessToken();
      await tenants.updateOne({ _id: tenant._id }, { $set: { tokenHash: tokenDigest(token), lastLoginAt: new Date() } });
      response(res, 200, { token, gymId: tenant.gymId });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/backups") {
      const session = await authenticate(req);
      if (!session) {
        response(res, 401, { error: "Backup sign-in is required." });
        return;
      }
      const suppliedGym = req.headers["x-gym-id"];
      const suppliedHash = req.headers["x-snapshot-sha256"];
      if (suppliedGym !== session.tenant.gymId || typeof suppliedHash !== "string" || !/^[a-f0-9]{64}$/.test(suppliedHash)) {
        response(res, 400, { error: "Invalid backup metadata." });
        return;
      }
      if (req.headers["content-type"] !== "application/gzip") {
        response(res, 415, { error: "A compressed SQLite backup is required." });
        return;
      }
      const bytes = await readBody(req, limit);
      const actualHash = createHash("sha256").update(bytes).digest("hex");
      if (actualHash !== suppliedHash) {
        response(res, 400, { error: "Backup checksum did not match." });
        return;
      }
      const upload = backups.openUploadStream(`gym-${session.tenant.gymId}-${Date.now()}.sqlite.gz`, {
        contentType: "application/gzip",
        metadata: { gymId: session.tenant.gymId, sha256: actualHash, createdAt: new Date() }
      });
      await pipeline(Readable.from(bytes), upload);
      await retainBackups(session.tenant.gymId);
      response(res, 201, { ok: true, createdAt: new Date().toISOString() });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/backups/latest") {
      const session = await authenticate(req);
      if (!session) {
        response(res, 401, { error: "Backup sign-in is required." });
        return;
      }
      const file = await db.collection("backups.files").find({ "metadata.gymId": session.tenant.gymId }).sort({ uploadDate: -1 }).limit(1).next();
      if (!file) {
        response(res, 404, { error: "No cloud backup was found for this gym." });
        return;
      }
      res.writeHead(200, {
        "content-type": "application/gzip",
        "content-length": file.length,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-gym-id": session.tenant.gymId,
        "x-snapshot-sha256": file.metadata.sha256 || ""
      });
      await pipeline(backups.openDownloadStream(file._id), res);
      return;
    }

    response(res, 404, { error: "Endpoint not found." });
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const status = Number(error?.status) || 500;
    response(res, status, { error: status >= 500 ? "Backup service could not complete the request." : error.message });
    if (status >= 500) console.error("Backup request failed", error?.name || "Error");
  }
});

const port = Number(process.env.PORT || 38643);
server.listen(port, "0.0.0.0", () => console.log(`Gym backup API listening on ${port}.`));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
  });
}
