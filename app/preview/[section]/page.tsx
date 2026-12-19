import { notFound } from "next/navigation";
import { previewData } from "@/lib/preview-data";
import Shell from "@/components/shell";
import WorkspaceView from "@/components/workspace-view";
export const dynamic="force-dynamic";
export default async function Preview({params}:{params:Promise<{section:string}>}) {
 if(process.env.NODE_ENV!=="development")notFound();
 const {section}=await params;
 if(!["dashboard","members","plans","payments","attendance","reminders","expenses","reports","settings"].includes(section))notFound();
 const data=previewData();
 return <Shell gymName={data.gym.name} email="Local preview" preview><WorkspaceView key={section} section={section} data={data} preview/></Shell>;
}

