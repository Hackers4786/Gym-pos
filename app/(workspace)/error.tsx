"use client";
export default function ErrorPage({reset}:{error:Error;reset:()=>void}) {
 return <div className="empty"><h2>Workspace unavailable</h2><p>Check the database connection and try again.</p><button className="primary" onClick={reset}>Retry</button></div>;
}

