"use client";
import { useEffect, useState } from "react";
import { Fingerprint } from "lucide-react";
import { fingerprintSetupStatus } from "@/lib/actions";
export default function FingerprintSetup() {
 const [configured,setConfigured]=useState<boolean|null>(null);
 useEffect(()=>{let live=true;void fingerprintSetupStatus().then(s=>{if(live)setConfigured(s.configured);}).catch(()=>{});return ()=>{live=false;};},[]);
 return <section className="panel fingerprint-panel">
  <div className="panel-head"><div><div className="eyebrow">DEVICE INTEGRATION</div><h2>Fingerprint check-in</h2></div><Fingerprint size={22}/></div>
  <p className="muted">The current bridge can mark attendance only after a compatible scanner recognizes a fingerprint and sends the member number.</p>
  <div className="notice"><strong>Member fingerprint enrollment is not connected yet.</strong><p>To capture a member’s thumb while adding them, the POS needs the exact scanner model’s enrollment SDK. A browser alone cannot enroll or match a USB fingerprint reader.</p></div>
  <span className={"pill "+(configured?"active":"upcoming")}>{configured===null?"Checking configuration":configured?"Server configured · device setup required":"Scanner configuration required"}</span>
  <details><summary>Setup instructions</summary><p>Once the reader SDK is installed, enroll each consenting member on the scanner using their POS member number. Configure the signed bridge as described in the project’s fingerprint setup guide. Fingerprint images and templates stay on the device.</p></details>
 </section>;
}
