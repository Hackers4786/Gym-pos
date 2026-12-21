"use client";
import { Printer } from "lucide-react";
import { balance, money } from "@/lib/domain";
import type { GymData, Payment } from "@/lib/types";
import { Modal } from "./ui";
import { COMPANY_NAME } from "@/lib/branding";

export default function PaymentReceipt({payment,data,close}:{payment:Payment;data:GymData;close:()=>void}) {
 const cycle=data.memberships.find(c=>c.id===payment.membership_id);
 const member=data.members.find(m=>m.id===cycle?.member_id);
 const plan=data.plans.find(p=>p.id===cycle?.plan_id);
 const alreadyLoaded=data.payments.some(p=>p.id===payment.id);
 const remaining=cycle?Math.max(0,balance(cycle,data)-(alreadyLoaded?0:Number(payment.amount))):null;
 const cash=(n:number)=>money(n,data.gym.currency);
 const method={cash:"Cash",bank:"Bank transfer",online:"Online"}[payment.method];
 return <Modal title="Payment receipt" onClose={close}>
  <article className="print-area receipt-paper">
   <header className="receipt-header"><div><div className="receipt-kicker">GYM PAYMENT</div><h2>{data.gym.name}</h2></div><span className="receipt-paid">Payment received</span></header>
   <div className="receipt-meta"><div><small>Receipt number</small><strong>{payment.id}</strong></div><div><small>Payment date</small><strong>{payment.paid_on}</strong></div></div>
   <div className="receipt-member"><small>Received from</small><strong>{member?.name??"Member"}</strong>{member&&<span>Member #{member.member_code}</span>}</div>
   <div className="receipt-line"><span>{plan?.name??"Membership"}</span><strong>{cash(Number(payment.amount))}</strong></div>
   {cycle&&<p className="receipt-period">Billing period · {cycle.start_date} to {cycle.end_date}</p>}
   <div className="receipt-total"><span>Amount received</span><strong>{cash(Number(payment.amount))}</strong></div>
   <div className="receipt-meta"><div><small>Payment method</small><strong>{method}</strong></div><div><small>Reference</small><strong>{payment.reference||"—"}</strong></div></div>
   {remaining!==null&&<p className="receipt-period">Remaining balance on this cycle · {cash(remaining)}</p>}
   <footer className="receipt-footer"><span>Thank you for your payment.</span><strong>{COMPANY_NAME}</strong></footer>
  </article>
  <div className="modal-actions"><button className="secondary" onClick={close}>Close</button><button className="primary" onClick={()=>window.print()}><Printer size={16}/> Print receipt</button></div>
 </Modal>;
}
