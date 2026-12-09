// lib/features.ts: switches for parts of the app.
// The AI assistant ("Talk to Continuity" and the /call page) is off unless NEXT_PUBLIC_AGENT_ON=1 is set
// in web/.env.local and in Vercel (then redeploy, since NEXT_PUBLIC_ values are read at build time).
export const AGENT_ON = process.env.NEXT_PUBLIC_AGENT_ON === "1";
