-- The time step of the last accepted 2FA code, so one code cannot be used twice
ALTER TABLE messages ADD COLUMN totp_last_step INTEGER;
