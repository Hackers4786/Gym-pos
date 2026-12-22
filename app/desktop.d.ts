export {};

declare global {
 interface Window {
  gymDesktop?: {
   backupStatus(): Promise<{connected:boolean;email:string|null;apiUrl:string|null;lastBackupAt:string|null;lastError:string|null}>;
   connectBackup(input:{apiUrl:string;email:string;password:string;gymId:string;mode:"register"|"login"}):Promise<{ok:boolean;message:string;status?:{lastBackupAt:string|null;lastError:string|null}}>;
   backupNow():Promise<{ok:boolean;message:string;status?:{lastBackupAt:string|null;lastError:string|null}}>;
   restoreBackup(input:{apiUrl:string;email:string;password:string}):Promise<{ok:boolean;message:string;origin?:string}>;
  };
 }
}
