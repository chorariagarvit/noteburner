-- Envelope: an optional look around a message (paper, pattern, seal, typeface).
-- A short design code such as `kraft.linen.flame.classic`, validated against allow-lists by the server.
-- NULL for every existing and every plain message. See docs/ENVELOPE_DESIGN.md.
ALTER TABLE messages ADD COLUMN envelope TEXT;
