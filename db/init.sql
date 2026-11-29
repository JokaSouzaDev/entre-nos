CREATE TABLE IF NOT EXISTS cinema_rooms (
  id text PRIMARY KEY,
  host_hash text NOT NULL,
  invite_hash text NOT NULL,
  guest_hash text,
  host_seen bigint NOT NULL,
  guest_seen bigint NOT NULL DEFAULT 0,
  expires bigint NOT NULL,
  video text,
  playing boolean NOT NULL DEFAULT false,
  position double precision NOT NULL DEFAULT 0,
  changed bigint NOT NULL,
  version integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS cinema_rooms_expires_idx ON cinema_rooms (expires);
