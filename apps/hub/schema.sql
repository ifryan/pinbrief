CREATE TABLE projects (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE);
CREATE TABLE project_origins (project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE, origin TEXT NOT NULL, PRIMARY KEY(project_id,origin));
CREATE TABLE reviewers (project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,id TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(project_id,id));
CREATE TABLE sessions (project_id INTEGER NOT NULL,reviewer_id TEXT NOT NULL,origin TEXT NOT NULL,renewal_digest TEXT NOT NULL,renewal_until INTEGER NOT NULL,
 PRIMARY KEY(project_id,renewal_digest),FOREIGN KEY(project_id,reviewer_id) REFERENCES reviewers ON DELETE CASCADE);
CREATE TABLE access_credentials (project_id INTEGER NOT NULL,renewal_digest TEXT NOT NULL,digest TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(project_id,digest),FOREIGN KEY(project_id,renewal_digest) REFERENCES sessions ON DELETE CASCADE);
CREATE INDEX access_expiry ON access_credentials(expires);
CREATE TABLE comments (project_id INTEGER NOT NULL,id TEXT NOT NULL,route TEXT NOT NULL,author_id TEXT NOT NULL,status TEXT NOT NULL,record TEXT,deleted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(project_id,id),FOREIGN KEY(project_id,author_id) REFERENCES reviewers ON DELETE CASCADE);
CREATE INDEX comments_route ON comments(project_id,route);
CREATE INDEX comments_status ON comments(project_id,status);
CREATE TABLE replies (project_id INTEGER NOT NULL,comment_id TEXT NOT NULL,id TEXT NOT NULL,author_id TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(project_id,comment_id,id),FOREIGN KEY(project_id,comment_id) REFERENCES comments ON DELETE CASCADE,FOREIGN KEY(project_id,author_id) REFERENCES reviewers ON DELETE CASCADE);
CREATE TABLE activity (seq INTEGER PRIMARY KEY,project_id INTEGER NOT NULL,comment_id TEXT NOT NULL,kind TEXT NOT NULL,at TEXT NOT NULL,actor TEXT NOT NULL,actor_id TEXT NOT NULL,from_status TEXT,to_status TEXT,FOREIGN KEY(project_id,comment_id) REFERENCES comments ON DELETE CASCADE);
CREATE INDEX activity_thread ON activity(project_id,comment_id,seq);
CREATE TABLE idempotency_keys (project_id INTEGER NOT NULL,reviewer_id TEXT NOT NULL,key TEXT NOT NULL,operation TEXT NOT NULL,status INTEGER NOT NULL,response TEXT,PRIMARY KEY(project_id,reviewer_id,key),FOREIGN KEY(project_id,reviewer_id) REFERENCES reviewers ON DELETE CASCADE);
CREATE TABLE page_revisions (project_id INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,route TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(project_id,route));
PRAGMA user_version = 1;
