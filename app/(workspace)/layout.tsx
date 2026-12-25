import { workspaceOwner } from "@/lib/data";
import Shell from "@/components/shell";
export async function generateMetadata() {
 const {gym}=await workspaceOwner();
 return {title:gym.name+" • Gym Management"};
}
export default async function Workspace({children}:{children:React.ReactNode}) {
 const {gym,user}=await workspaceOwner();
 const attendanceEnabled="subscription" in gym?gym.subscription?.plan.attendance_enabled:true;
 const planName="subscription" in gym?gym.subscription?.plan.name:undefined;
 return <Shell gymName={gym.name} email={user.email??"Owner"} attendanceEnabled={attendanceEnabled} planName={planName}>{children}</Shell>;
}

