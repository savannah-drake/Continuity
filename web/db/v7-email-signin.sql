-- v7: sign in with email and password (alongside Google). Run once in Tiger's SQL editor (safe to re-run).
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;            -- scrypt, never the password itself
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ; -- set by Google sign-in or the email link

-- Google accounts already have a verified email
UPDATE users
SET email_verified_at = coalesce(email_verified_at, created_at)
WHERE google_sub IS NOT NULL
AND email IS NOT NULL;

-- One account per email address (case-insensitive)
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email)) WHERE email IS NOT NULL;

-- One-time links for "forgot password" and "confirm your email" (only a hash of the token is stored)
CREATE TABLE IF NOT EXISTS auth_tokens (
token_hash TEXT PRIMARY KEY,
user_id INT NOT NULL REFERENCES users ON DELETE CASCADE,
purpose TEXT NOT NULL CHECK (purpose IN ('reset', 'verify')),
expires_at TIMESTAMPTZ NOT NULL,
used_at TIMESTAMPTZ
);

-- Failed sign-ins, to slow down password guessing (kept 1 day)
CREATE TABLE IF NOT EXISTS auth_attempts (
email TEXT NOT NULL,
attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_attempts_by_email ON auth_attempts (email, attempted_at);

-- Second step for email sign-in: a text-message code to the person's phone
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_phone TEXT;                  -- +14045550100, set once a code is confirmed
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_phone_verified_at TIMESTAMPTZ;
