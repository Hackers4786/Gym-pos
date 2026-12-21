import { database, transaction, uid, now, audit } from "./core.ts";

export function recordLocalFingerprint(gym:string,code:number,event:string) {
 return transaction(()=>{
  const db=database();
  db.exec(`CREATE TABLE IF NOT EXISTS fingerprint_events (
   gym_id TEXT NOT NULL REFERENCES gyms(id),event_id TEXT NOT NULL,status TEXT NOT NULL,
   created_at TEXT NOT NULL,PRIMARY KEY(gym_id,event_id))`);
  const prior=db.prepare("SELECT status FROM fingerprint_events WHERE gym_id=? AND event_id=?").get(gym,event);
  if(prior)return String(prior.status);
  const member=db.prepare("SELECT id FROM members WHERE gym_id=? AND member_code=? AND archived_at IS NULL").get(gym,code);
  const owner=db.prepare("SELECT id FROM owners WHERE gym_id=?").get(gym);
  if(!member||!owner)return "member_not_found";
  const open=db.prepare("SELECT id FROM attendance WHERE gym_id=? AND member_id=? AND checked_out IS NULL").get(gym,String(member.id));
  const status=open?"already_checked_in":"checked_in";
  if(!open) {
   const id=uid();
   db.prepare("INSERT INTO attendance VALUES (?,?,?,?,?)").run(id,gym,String(member.id),now(),null);
   audit(gym,String(owner.id),"attendance","fingerprint_checkin",id);
  }
  db.prepare("INSERT INTO fingerprint_events VALUES (?,?,?,?)").run(gym,event,status,now());
  return status;
 });
}
