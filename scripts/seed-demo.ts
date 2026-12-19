import { database, transaction, uid, audit } from "../lib/local/core.ts";
import { localMutate, localLoadData } from "../lib/local/service.ts";
import { dateInZone, shiftDay } from "../lib/domain.ts";
const email=(process.argv[2]||"").trim().toLowerCase();
if(!email)throw new Error("Usage: npm run demo:seed -- owner@email");
const db=database();
const owner=db.prepare("SELECT o.id AS owner_id,g.id,g.name,g.currency,g.timezone FROM owners o JOIN gyms g ON g.id=o.gym_id WHERE o.email=?").get(email);
if(!owner)throw new Error("Owner not found. Create the owner first.");
const gym={id:String(owner.id),name:String(owner.name),currency:String(owner.currency),timezone:String(owner.timezone)};
const ownerId=String(owner.owner_id), existing=localLoadData(gym);
if(existing.members.length||existing.plans.length||existing.expenses.length||existing.payments.length) {
 throw new Error("This gym already has records. Demo seeding only runs on an empty gym.");
}
function write(kind:string,value:unknown) {
 const result=localMutate(kind,value,gym.id,ownerId);
 if(!result.ok)throw new Error(kind+": "+result.message);
}
const today=dateInZone(new Date(),gym.timezone);
const plans=[
 {name:"Monthly",duration_months:1,duration_days:0,price:6000,description:"Standard gym access",active:true},
 {name:"Quarterly",duration_months:3,duration_days:0,price:16500,description:"Three months of access",active:true},
 {name:"Six Months",duration_months:6,duration_days:0,price:30000,description:"Six-month membership",active:true},
 {name:"Yearly",duration_months:12,duration_days:0,price:55000,description:"Annual membership",active:true},
 {name:"Weekly",duration_months:0,duration_days:7,price:2000,description:"Seven-day access",active:true}
];
plans.forEach(p=>write("plan",p));
const names=["Ayesha Khan","Hamza Ali","Sara Ahmed","Usman Malik","Zoya Shah","Bilal Hussain","Hira Farooq","Daniyal Iqbal","Noor Siddiqui","Ali Raza","Mahnoor Aslam","Ahmed Riaz","Fatima Tariq","Saad Akram","Mariam Hassan","Omar Javed","Anum Sheikh","Hassan Mir","Sana Qureshi","Zain Abbas","Laiba Noor","Asad Latif","Iqra Saeed","Faisal Shah","Amna Nadeem","Rehan Tariq","Mehak Ali","Taha Zafar"];
names.forEach((name,i)=>write("member",{
 name,phone:"+120255501"+String(100+i).padStart(2,"0"),
 whatsapp:"+120255501"+String(100+i).padStart(2,"0"),
 whatsapp_consent:i%4!==0,photo_url:"",registered_on:shiftDay(today,-(i*3+1))
}));
let data=localLoadData(gym);
const ordered=[...data.members].sort((a,b)=>a.member_code-b.member_code);
for(let i=0;i<26;i++) {
 const plan=data.plans.find(p=>p.name===(i%5===0?"Quarterly":"Monthly"))!;
 const start=i>=22?shiftDay(today,-65-i%3):i<4?shiftDay(today,-27+i*2):shiftDay(today,-(i%18+1));
 write("membership",{member_id:ordered[i].id,plan_id:plan.id,start_date:start,discount:i%8===0?500:0});
}
data=localLoadData(gym);
for(let i=0;i<26;i++) {
 const c=data.memberships.find(c=>c.member_id===ordered[i].id)!;
 if(i%6===0)continue;
 const due=c.fee-c.discount,amount=i%5===0?Math.round(due/2):due;
 const paid=shiftDay(today,-(i%14));
  write("payment",{membership_id:c.id,amount,method:i%3===0?"bank":"cash",verified:true,paid_on:paid<c.start_date?c.start_date:paid,reference:"DEMO-"+String(i+1).padStart(3,"0"),request_id:uid()});
}
const expenses=[
 ["Rent",35000,0,"Monthly studio rent"],["Electricity",8500,1,"Electricity bill"],
 ["Salaries",18000,2,"Trainer salaries"],["Cleaning",2200,3,"Cleaning supplies"],
 ["Maintenance",3200,5,"Equipment servicing"],["Equipment",4500,8,"Training equipment"]
] as const;
for(const [category,amount,days,description] of expenses)
 write("expense",{category,amount,expense_date:shiftDay(today,-days),description});
transaction(()=>{
 const insert=db.prepare("INSERT INTO attendance VALUES (?,?,?,?,?)");
 for(let i=0;i<12;i++) {
  const checkIn=new Date(Date.now()-(i+1)*5*60000).toISOString();
  const out=i%3===0?new Date(Date.parse(checkIn)+60000).toISOString():null;
  const id=uid();insert.run(id,gym.id,ordered[i].id,checkIn,out);audit(gym.id,ownerId,"attendance","insert",id);
 }
});
console.log("Demo records added to "+gym.name+". Sign in to view them.");
