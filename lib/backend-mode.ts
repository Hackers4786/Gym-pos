export function localEnabled() {
 const mode=process.env.GYM_BACKEND;
 if(mode==="local")return true;
 if(mode==="supabase")return false;
 return !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
}

