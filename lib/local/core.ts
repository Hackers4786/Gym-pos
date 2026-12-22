import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from "node:crypto";
const schema=
"CREATE TABLE IF NOT EXISTS gyms (id TEXT PRIMARY KEY, name TEXT NOT NULL, currency TEXT NOT NULL, timezone TEXT NOT NULL, created_at TEXT NOT NULL);"+
"CREATE TABLE IF NOT EXISTS owners (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, gym_id TEXT NOT NULL UNIQUE REFERENCES gyms(id));"+
"CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id), expires_at INTEGER NOT NULL);"+
"CREATE TABLE IF NOT EXISTS login_attempts (email TEXT PRIMARY KEY, failures INTEGER NOT NULL, reset_at INTEGER NOT NULL);"+
"CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),member_code INTEGER NOT NULL,name TEXT NOT NULL,phone TEXT NOT NULL,whatsapp TEXT,whatsapp_consent INTEGER NOT NULL,photo_url TEXT,registered_on TEXT NOT NULL,archived_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(gym_id,id),UNIQUE(gym_id,member_code));"+
"CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),name TEXT NOT NULL,duration_months INTEGER NOT NULL,duration_days INTEGER NOT NULL,price_cents INTEGER NOT NULL CHECK(price_cents>=0),description TEXT NOT NULL,active INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(gym_id,id),CHECK((duration_months>0 AND duration_days=0) OR (duration_months=0 AND duration_days>0)));"+
"CREATE TABLE IF NOT EXISTS memberships (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),member_id TEXT NOT NULL,plan_id TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,fee_cents INTEGER NOT NULL CHECK(fee_cents>=0),discount_cents INTEGER NOT NULL CHECK(discount_cents>=0 AND discount_cents<=fee_cents),created_at TEXT NOT NULL,UNIQUE(gym_id,id),UNIQUE(gym_id,member_id,start_date),FOREIGN KEY(gym_id,member_id) REFERENCES members(gym_id,id),FOREIGN KEY(gym_id,plan_id) REFERENCES plans(gym_id,id),CHECK(end_date>=start_date));"+
"CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),membership_id TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),method TEXT NOT NULL CHECK(method IN ('cash','bank','online')),paid_on TEXT NOT NULL,reference TEXT,request_id TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(gym_id,request_id),FOREIGN KEY(gym_id,membership_id) REFERENCES memberships(gym_id,id));"+
"CREATE UNIQUE INDEX IF NOT EXISTS payment_reference ON payments(gym_id,lower(reference)) WHERE reference IS NOT NULL;"+
"CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),member_id TEXT NOT NULL,checked_in TEXT NOT NULL,checked_out TEXT,FOREIGN KEY(gym_id,member_id) REFERENCES members(gym_id,id));"+
"CREATE UNIQUE INDEX IF NOT EXISTS attendance_open ON attendance(gym_id,member_id) WHERE checked_out IS NULL;"+
"CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),category TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),expense_date TEXT NOT NULL,description TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);"+
"CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),membership_id TEXT NOT NULL,sent_at TEXT NOT NULL,UNIQUE(gym_id,membership_id),FOREIGN KEY(gym_id,membership_id) REFERENCES memberships(gym_id,id));"+
"CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL REFERENCES gyms(id),owner_id TEXT NOT NULL REFERENCES owners(id),entity TEXT NOT NULL,operation TEXT NOT NULL,record_id TEXT,created_at TEXT NOT NULL);"+
"CREATE INDEX IF NOT EXISTS membership_member ON memberships(gym_id,member_id);"+
"CREATE INDEX IF NOT EXISTS payment_cycle ON payments(gym_id,membership_id);"+
"CREATE INDEX IF NOT EXISTS attendance_gym ON attendance(gym_id,checked_in);"+
"CREATE INDEX IF NOT EXISTS expense_gym ON expenses(gym_id,expense_date);";
const globalDb=globalThis as typeof globalThis & {pulseDb?:DatabaseSync; pulseDbPath?:string};
const migrated=new WeakSet<DatabaseSync>();
function ensureRenewalSchema(db:DatabaseSync) {
 if(migrated.has(db))return;
 db.exec(`CREATE TABLE IF NOT EXISTS renewal_schedules (
  gym_id TEXT NOT NULL,member_id TEXT NOT NULL,plan_id TEXT NOT NULL,anchor_date TEXT NOT NULL,
  duration_months INTEGER NOT NULL,duration_days INTEGER NOT NULL,fee_cents INTEGER NOT NULL,discount_cents INTEGER NOT NULL,
  next_index INTEGER NOT NULL,enabled INTEGER NOT NULL,paused_reason TEXT,
  PRIMARY KEY(gym_id,member_id),
  FOREIGN KEY(gym_id,member_id) REFERENCES members(gym_id,id),
  FOREIGN KEY(gym_id,plan_id) REFERENCES plans(gym_id,id)
 );`);
 migrated.add(db);
}
export function database() {
 const path=resolve(process.env.GYM_DATA_PATH||".data/gym.sqlite");
 if(globalDb.pulseDb && globalDb.pulseDbPath===path) {
  ensureRenewalSchema(globalDb.pulseDb);return globalDb.pulseDb;
 }
 mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);
 try{chmodSync(path,0o600);}catch{}
 db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
 db.exec(schema);
 ensureRenewalSchema(db);
 globalDb.pulseDb=db;globalDb.pulseDbPath=path;
 return db;
}
export function transaction<T>(fn:()=>T):T {
 const db=database();db.exec("BEGIN IMMEDIATE");
 try{const result=fn();db.exec("COMMIT");return result;}catch(e){db.exec("ROLLBACK");throw e;}
}
export function ownerExists() {
 return !!database().prepare("SELECT 1 FROM owners LIMIT 1").get();
}
export const uid=()=>randomUUID();
export const now=()=>new Date().toISOString();
const tokenHash=(token:string)=>createHash("sha256").update(token).digest("hex");
async function hashPassword(password:string,salt:string) {
 const key=await new Promise<Buffer>((resolve,reject)=>{
  scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(key));
 });
 return key.toString("hex");
}
export async function createOwner(email:string,password:string,name:string) {
 email=email.trim().toLowerCase();name=name.trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new Error("Enter a valid email.");
 if(password.length<12||password.length>256)throw new Error("Password must contain 12–256 characters.");
 if(!name||name.length>120)throw new Error("Enter a gym name up to 120 characters.");
 const salt=randomBytes(32).toString("hex"),hash=await hashPassword(password,salt),gym=uid(),owner=uid();
 transaction(()=>{
  const db=database();
  if(db.prepare("SELECT 1 FROM owners LIMIT 1").get())throw new Error("An owner account already exists.");
  db.prepare("INSERT INTO gyms VALUES (?,?,?,?,?)").run(gym,name,"PKR","Asia/Karachi",now());
  db.prepare("INSERT INTO owners VALUES (?,?,?,?,?)").run(owner,email,hash,salt,gym);
 });
 return {owner,gym};
}
export async function authenticate(email:string,password:string):Promise<string|null> {
 email=email.trim().toLowerCase();
 if(email.length>254||password.length>256)return null;
 const db=database(), t=Date.now();
 const attempt=db.prepare("SELECT failures,reset_at FROM login_attempts WHERE email=?").get(email);
 if(attempt && Number(attempt.reset_at)>t && Number(attempt.failures)>=5)return null;
 const owner=db.prepare("SELECT id,password_hash,salt FROM owners WHERE email=?").get(email);
 const hash=await hashPassword(password,String(owner?.salt??"0".repeat(64)));
 const expected=Buffer.from(String(owner?.password_hash??"0".repeat(128)),"hex");
 const valid=expected.length===64 && timingSafeEqual(Buffer.from(hash,"hex"),expected) && !!owner;
 if(!valid) {
  transaction(()=>{
   const a=db.prepare("SELECT failures,reset_at FROM login_attempts WHERE email=?").get(email);
   const active=!!a && Number(a.reset_at)>t;
   db.prepare("INSERT INTO login_attempts VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET failures=excluded.failures,reset_at=excluded.reset_at")
    .run(email,active?Number(a!.failures)+1:1,active?Number(a!.reset_at):t+15*60*1000);
  });
  return null;
 }
 const token=randomBytes(32).toString("hex");
 transaction(()=>{
  db.prepare("DELETE FROM login_attempts WHERE email=?").run(email);
  db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(t);
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(tokenHash(token),String(owner!.id),t+12*60*60*1000);
 });
 return token;
}
export function sessionOwner(token:string|undefined) {
 if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
 const row=database().prepare("SELECT o.id AS owner_id,o.email,g.id,g.name,g.currency,g.timezone FROM sessions s JOIN owners o ON o.id=s.owner_id JOIN gyms g ON g.id=o.gym_id WHERE s.token_hash=? AND s.expires_at>?").get(tokenHash(token),Date.now());
 if(!row)return null;
 return {user:{id:String(row.owner_id),email:String(row.email)},gym:{id:String(row.id),name:String(row.name),currency:String(row.currency),timezone:String(row.timezone)}};
}
export function revokeSession(token:string|undefined) {
 if(token)database().prepare("DELETE FROM sessions WHERE token_hash=?").run(tokenHash(token));
}
export function audit(gym:string,owner:string,entity:string,operation:string,record:string) {
 database().prepare("INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?)").run(uid(),gym,owner,entity,operation,record,now());
}

