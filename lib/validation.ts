import { z } from "zod";
import { normalizePhone } from "./domain.ts";
export const id=z.string().uuid();
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+"T12:00:00Z");return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;},"Invalid date");
const amount=z.coerce.number().finite().min(0).max(9999999999).refine(n=>Math.abs(n*100-Math.round(n*100))<0.00001,"Use at most two decimal places");
const name=z.string().trim().min(1).max(120);
const phone=z.string().trim().min(5).max(40);
const whatsapp=z.string().trim().max(40).optional().transform(v=>v?normalizePhone(v):null);
const photo=z.string().trim().max(2000).optional().refine(v=>!v||/^https:\/\/[^\s]+$/i.test(v),"Photo must use HTTPS").transform(v=>v||null);
export const member=z.object({id:id.optional(),name,phone,whatsapp:z.string().trim().max(40).optional().refine(v=>!v||!!normalizePhone(v),"Use an international WhatsApp number with country code").pipe(whatsapp),whatsapp_consent:z.boolean(),photo_url:photo,registered_on:day})
 .refine(v=>!v.whatsapp_consent||!!v.whatsapp,"Consent requires a valid WhatsApp number");
export const plan=z.object({id:id.optional(),name,duration_months:z.coerce.number().int().min(0).max(120),duration_days:z.coerce.number().int().min(0).max(3660),price:amount,description:z.string().max(500),active:z.boolean()})
 .refine(v=>(v.duration_months>0&&v.duration_days===0)||(v.duration_months===0&&v.duration_days>0),"Choose months or days");
export const expense=z.object({id:id.optional(),category:z.enum(["Rent","Electricity","Salaries","Equipment","Maintenance","Cleaning","Other"]),amount:amount.refine(n=>n>0),expense_date:day,description:z.string().trim().min(1).max(500)});
export const membership=z.object({member_id:id,plan_id:id,start_date:day,discount:amount});
const customPlan=z.object({name,duration_months:z.coerce.number().int().min(0).max(120),duration_days:z.coerce.number().int().min(0).max(3660),price:amount})
 .refine(v=>(v.duration_months>0&&v.duration_days===0)||(v.duration_months===0&&v.duration_days>0),"Choose months or days");
export const assignment=z.object({member_id:id.optional(),member:member.optional(),plan_id:id.optional(),custom_plan:customPlan.optional(),start_date:day,discount:amount,repeat:z.boolean()})
 .refine(v=>!!v.member_id!==!!v.member,"Choose an existing member or enter a new member")
 .refine(v=>!!v.plan_id!==!!v.custom_plan,"Choose a plan or create a custom plan");
export const payment=z.object({membership_id:id,amount:amount.refine(n=>n>0),method:z.enum(["cash","bank","online"]),paid_on:day,reference:z.string().trim().max(120),request_id:id,verified:z.boolean().optional()})
 .refine(v=>v.method==="cash"||v.verified===true,"Confirm that the online payment was received.");
export const settings=z.object({name,currency:z.string().regex(/^[A-Z]{3}$/),timezone:z.string().refine(v=>{try{new Intl.DateTimeFormat("en",{timeZone:v});return true;}catch{return false;}},"Invalid timezone")});

