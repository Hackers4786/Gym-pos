import { DatabaseSync } from "node:sqlite";
import { dateInZone, shiftDay } from "./domain";
import type { GymData } from "./types";

// Isolated fictional records for the development preview. No Supabase access.
export function previewData():GymData {
 const today=dateInZone(new Date(),"Asia/Karachi");
 const db=new DatabaseSync(":memory:");
 const tables=["members","plans","memberships","payments","attendance","expenses","reminders"] as const;
 for(const table of tables) db.exec("CREATE TABLE "+table+" (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
 function insert<T extends {id:string}>(table:typeof tables[number],row:T) {
  db.prepare("INSERT INTO "+table+" (id,payload) VALUES (?,?)").run(row.id,JSON.stringify(row));
 }
 const names=["Ayesha Khan","Hamza Ali","Sara Ahmed","Usman Malik","Zoya Shah","Bilal Hussain","Hira Farooq","Daniyal Iqbal","Noor Siddiqui","Ali Raza","Mahnoor Aslam","Ahmed Riaz","Fatima Tariq","Saad Akram","Mariam Hassan","Omar Javed","Anum Sheikh","Hassan Mir","Sana Qureshi","Zain Abbas","Laiba Noor","Asad Latif","Iqra Saeed","Faisal Shah","Amna Nadeem","Rehan Tariq","Mehak Ali","Taha Zafar","Eman Rauf","Farhan Awan","Kiran Anwar","Adnan Raza","Saba Malik","Shayan Khan","Rida Ahmed","Waleed Ahmed","Areeba Ali","Noman Shah","Meera Khan","Zubair Hassan","Alina Noor","Arham Ali"];
 const plans=[{id:"p1",name:"Monthly",duration_months:1,duration_days:0,price:6000,description:"Standard access",active:true},{id:"p2",name:"Quarterly",duration_months:3,duration_days:0,price:16500,description:"Three months",active:true},{id:"p3",name:"Yearly",duration_months:12,duration_days:0,price:60000,description:"Annual access",active:true}];
 plans.forEach(p=>insert("plans",p));
 names.forEach((name,i)=>{
  const registered=shiftDay(today,-(i*3+1));
  insert("members",{id:"m"+i,gym_id:"demo",member_code:1001+i,name,phone:"03000000000",whatsapp:"923000000000",whatsapp_consent:i%4!==0,photo_url:null,registered_on:registered,archived_at:null,created_at:registered+"T09:00:00Z"});
  if(i>38)return;
  const start=i<5?shiftDay(today,-28+i*5):i>33?shiftDay(today,-45-i%4):shiftDay(today,-(i%24+1));
  const end=i<5?shiftDay(today,2+i*5):i>33?shiftDay(today,-12-i%4):shiftDay(today,30-(i%24+1));
  const fee= i%5===0?16500:6000;
  insert("memberships",{id:"c"+i,member_id:"m"+i,plan_id:i%5===0?"p2":"p1",start_date:start,end_date:end,fee,discount:0,created_at:start+"T09:00:00Z"});
  const paid=i%6===0?0:i%7===0?3000:fee;
  if(paid) {
   const paidOn=shiftDay(today,-(i*7%29));
   insert("payments",{id:"pay"+i,membership_id:"c"+i,amount:paid,method:i%3===0?"bank":"cash",paid_on:paidOn,reference:null,created_at:paidOn+"T10:00:00Z"});
  }
  if(i<18)insert("attendance",{id:"a"+i,member_id:"m"+i,checked_in:today+"T"+String(4+Math.floor(i/3)).padStart(2,"0")+":15:00Z",checked_out:null});
 });
 for(let i=0;i<16;i++){
  const d=shiftDay(today,-i*2);
  insert("expenses",{id:"e"+i,category:["Rent","Electricity","Cleaning","Equipment","Salaries","Maintenance"][i%6],amount:[35000,8500,2200,4500,18000,3200][i%6],expense_date:d,description:"Demo operating expense"});
 }
 const read=(table:typeof tables[number])=>db.prepare("SELECT payload FROM "+table+" ORDER BY id").all().map(r=>JSON.parse(String(r.payload)));
 const data={gym:{id:"demo",name:"Pulse Fitness Studio",currency:"PKR",timezone:"Asia/Karachi"},today,
  members:read("members"),plans:read("plans"),memberships:read("memberships"),payments:read("payments"),attendance:read("attendance"),expenses:read("expenses"),reminders:read("reminders")};
 db.close();return data as GymData;
}

