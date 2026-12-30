CREATE TABLE IF NOT EXISTS items (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 description TEXT NOT NULL,
 category TEXT NOT NULL,
 line TEXT NOT NULL,
 station TEXT NOT NULL,
 found TEXT NOT NULL,
 photo TEXT,
 visual TEXT,
 embedding TEXT,
 source TEXT,
 status TEXT NOT NULL DEFAULT 'Waiting',
 created TEXT NOT NULL,
 creator TEXT NOT NULL DEFAULT 'seed'
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS watches (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 query TEXT NOT NULL,
 line TEXT,
 category TEXT,
 journey TEXT,
 created TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS alerts (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 watch_id TEXT NOT NULL,
 item_id TEXT NOT NULL,
 title TEXT NOT NULL,
 station TEXT NOT NULL,
 query TEXT NOT NULL,
 score REAL NOT NULL,
 created TEXT NOT NULL,
 seen INTEGER NOT NULL DEFAULT 0,
 UNIQUE(watch_id,item_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS claims (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 item_id TEXT NOT NULL,
 name TEXT NOT NULL,
 contact TEXT NOT NULL,
 proof TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'Pending',
 created TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS staff_sessions (
 token_hash TEXT PRIMARY KEY,
 username TEXT NOT NULL,
 expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS item_station ON items(station,status,found);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS watches_owner ON watches(owner, active);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS alerts_owner ON alerts(owner, seen);
