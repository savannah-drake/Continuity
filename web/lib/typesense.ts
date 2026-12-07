// lib/typesense.ts
// Server-only Typesense clients. Never import this from a "use client" component.
import Typesense from "typesense";

// Turn Typesense off (credits ran out, cluster deleted): set TYPESENSE_DISABLED=1, or remove TYPESENSE_HOST.
// Every search then fails instantly and the app uses its built-in fallbacks (local medication list,
// built-in support lines with 988 first, OpenStreetMap pharmacy search) instead of waiting on a timeout.
export const typesenseOn = () => process.env.TYPESENSE_DISABLED !== "1" && Boolean(process.env.TYPESENSE_HOST);
const off = { collections: () => { throw new Error("typesense_disabled"); } } as unknown as InstanceType<typeof Typesense.Client>;

const node = {
  host: process.env.TYPESENSE_HOST!, // e.g. xxx.a1.typesense.net (no https://)
  port: 443,
  protocol: "https",
};

// Admin key: create collections + import data (scripts only)
export const typesenseAdmin = typesenseOn() ? new Typesense.Client({
  nodes: [node],
  apiKey: process.env.TYPESENSE_ADMIN_KEY!,
  connectionTimeoutSeconds: 10,
}) : off;

// Search-only key: used by the API routes
export const typesenseSearch = typesenseOn() ? new Typesense.Client({
  nodes: [node],
  apiKey: process.env.TYPESENSE_SEARCH_KEY!,
  connectionTimeoutSeconds: 3,
  numRetries: 0,
}) : off;

// Providers with no open slots get this far-future value so "opening before X" filters skip them
export const NO_OPENINGS = 4102444800; // 2100-01-01
