// lib/features.ts: on/off switches for features that cost money to run.
// AI_ENABLED controls "Talk to Continuity" (the voice/text AI assistant). It is OFF unless
// NEXT_PUBLIC_AI_ENABLED=true is set in .env.local and in Vercel. With it off, the Home card is hidden,
// /call shows a "paused" screen, alerts link to My care instead, and /api/call/token refuses to start a
// session, so no LiveKit room is created and the agent never runs (no AI credits spent).
// To turn the assistant back on: set NEXT_PUBLIC_AI_ENABLED=true and redeploy.
export const AI_ENABLED = process.env.NEXT_PUBLIC_AI_ENABLED === "true";
