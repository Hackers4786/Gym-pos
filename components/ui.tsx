"use client";
import { useEffect, useRef } from "react";
import { X, Inbox } from "lucide-react";
export function Modal({title,children,onClose,wide=false}:{title:string;children:React.ReactNode;onClose:()=>void;wide?:boolean}) {
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{const old=document.activeElement as HTMLElement|null;ref.current?.focus();
  const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};
  document.addEventListener("keydown",onKey);return ()=>{document.removeEventListener("keydown",onKey);old?.focus();};
 },[onClose]);
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className={"modal"+(wide?" modal-wide":"")} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={20}/></button></div>{children}</div></div>;
}
export function Empty({title="Nothing here yet",text="Records will appear here when you add them."}:{title?:string;text?:string}) {
 return <div className="empty"><Inbox size={27}/><strong>{title}</strong><p>{text}</p></div>;
}
export function Pill({value}:{value:string}) {
 return <span className={"pill "+value.toLowerCase()}>{value}</span>;
}
export function SectionHead({title,subtitle,children}:{title:string;subtitle?:string;children?:React.ReactNode}) {
 return <div className="section-head"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{children}</div>;
}

