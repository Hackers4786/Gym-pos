import { notFound } from "next/navigation";
import { loadData } from "@/lib/data";
import WorkspaceView from "@/components/workspace-view";
const sections=["dashboard","members","plans","payments","attendance","reminders","expenses","reports","settings"];
export default async function Section({params}:{params:Promise<{section:string}>}) {
 const {section}=await params;
 if(!sections.includes(section)) notFound();
 const data=await loadData();
 return <WorkspaceView key={section} section={section} data={data}/>;
}

