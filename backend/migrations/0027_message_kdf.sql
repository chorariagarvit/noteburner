-- Which key derivation the sender used (1: 300k PBKDF2 iterations, 2: 600k)
ALTER TABLE messages ADD COLUMN kdf INTEGER NOT NULL DEFAULT 1;
