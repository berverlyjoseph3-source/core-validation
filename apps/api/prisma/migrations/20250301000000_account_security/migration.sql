-- Tokens issued before this moment are refused (set on password change and "sign out other devices").
ALTER TABLE users ADD COLUMN sessions_valid_after TIMESTAMP(6);

-- Reset tokens are now stored only as hashes; any stored in clear text are retired.
UPDATE password_reset_tokens SET expires_at = NOW() WHERE used_at IS NULL AND expires_at > NOW();
