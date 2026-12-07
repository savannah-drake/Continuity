-- v7: rate limits. Run once in Tiger's SQL editor (safe to re-run).
CREATE TABLE IF NOT EXISTS rate_limits (
rate_key TEXT NOT NULL,
window_start TIMESTAMPTZ NOT NULL,
hits INT NOT NULL DEFAULT 0,
PRIMARY KEY (rate_key, window_start)
);
-- Old windows can be cleared any time
CREATE INDEX IF NOT EXISTS rate_limits_by_time ON rate_limits (window_start);
-- DELETE FROM rate_limits WHERE window_start < now() - INTERVAL '2 days';

-- Pharmacy search in Postgres (replaces the Typesense "pharmacies" collection).
-- Filled automatically the first time someone searches an area (from the NPI Registry).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS pharmacy_cache (
npi TEXT PRIMARY KEY,
pharmacy_name TEXT NOT NULL,
street TEXT,
city TEXT,
state TEXT,
zip TEXT NOT NULL,
phone TEXT,
lat DOUBLE PRECISION NOT NULL,
lng DOUBLE PRECISION NOT NULL,
updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pharmacy_cache_by_zip ON pharmacy_cache (zip);
CREATE INDEX IF NOT EXISTS pharmacy_cache_by_place ON pharmacy_cache (lat, lng);
CREATE INDEX IF NOT EXISTS pharmacy_cache_name_trgm ON pharmacy_cache USING gin (pharmacy_name gin_trgm_ops);
