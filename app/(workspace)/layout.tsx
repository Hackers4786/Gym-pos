import { workspaceOwner } from "@/lib/data";
import Shell from "@/components/shell";
export async function generateMetadata() {
 const {gym}=await workspaceOwner();
 return {title:gym.name+" • Gym Management"};
}
export default async function Workspace({children}:{children:React.ReactNode}) {
 const {gym,user}=await workspaceOwner();
 return <Shell gymName={gym.name} email={user.email??"Owner"}>{children}</Shell>;
}

