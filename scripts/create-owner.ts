import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createOwner } from "../lib/local/core.ts";
let muted=false;
const output=new Writable({write(chunk,_encoding,callback){if(!muted)process.stdout.write(chunk);callback();}});
const rl=createInterface({input:process.stdin,output,terminal:!!process.stdin.isTTY});
try {
 const email=process.env.GYM_OWNER_EMAIL||await rl.question("Owner email: ");
 const name=process.env.GYM_NAME||await rl.question("Gym name: ");
 let password=process.env.GYM_OWNER_PASSWORD;
 if(!password) {
  if(!process.stdin.isTTY)throw new Error("Set GYM_OWNER_PASSWORD for non-interactive provisioning.");
  process.stdout.write("Password (12+ characters, hidden): ");muted=true;
  password=await rl.question("");muted=false;process.stdout.write("\n");
 }
 await createOwner(email,password,name);
 console.log("Owner created. You can now sign in.");
} catch(e) {
 console.error(e instanceof Error?e.message:"Owner creation failed.");process.exitCode=1;
} finally {muted=false;rl.close();}

