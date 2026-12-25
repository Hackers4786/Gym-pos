export type Member = { id:string; gym_id:string; member_code:number; name:string; phone:string; whatsapp:string|null; whatsapp_consent:boolean; photo_url:string|null; registered_on:string; archived_at:string|null; created_at:string };
export type Plan = { id:string; name:string; duration_months:number; duration_days:number; price:number; description:string; active:boolean };
export type Membership = { id:string; member_id:string; plan_id:string; start_date:string; end_date:string; fee:number; discount:number; created_at:string };
export type Payment = { id:string; membership_id:string; amount:number; method:"cash"|"bank"|"online"; paid_on:string; reference:string|null; created_at:string; request_id?:string };
export type Attendance = { id:string; member_id:string; checked_in:string; checked_out:string|null };
export type Expense = { id:string; category:string; amount:number; expense_date:string; description:string };
export type Reminder = { id:string; membership_id:string; sent_at:string };
export type RenewalSchedule = {member_id:string;plan_id:string;anchor_date:string;duration_months:number;duration_days:number;next_index:number;enabled:boolean;next_date:string;paused_reason:string|null};
export type GymPlanEntitlements = {slug:string;name:string;monthly_price_pkr:number|null;max_members:number;max_branches:number;cloud_storage_bytes:number;attendance_enabled:boolean};
export type GymSubscription = {status:"pending_payment"|"active"|"suspended"|"cancelled";current_period_start:string|null;current_period_end:string|null;grace_ends_on:string|null;plan:GymPlanEntitlements;cloud_storage_bytes:number};
export type GymData = { gym:{id:string;name:string;currency:string;timezone:string;subscription?:GymSubscription}; members:Member[]; plans:Plan[]; memberships:Membership[]; payments:Payment[]; attendance:Attendance[]; expenses:Expense[]; reminders:Reminder[]; renewals?:RenewalSchedule[]; today:string };
export type Result = { ok:boolean; message:string };

