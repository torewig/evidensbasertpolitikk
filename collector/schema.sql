CREATE TABLE IF NOT EXISTS people (
  person_id TEXT PRIMARY KEY, first_name TEXT, last_name TEXT, party_id TEXT,
  county TEXT, role TEXT, title TEXT, last_seen TEXT);
CREATE TABLE IF NOT EXISTS proposals (
  proposal_id TEXT PRIMARY KEY, title TEXT, short_title TEXT, committee TEXT,
  status INTEGER, updated TEXT, reference TEXT, submitted_session TEXT, publication_id TEXT);
CREATE TABLE IF NOT EXISTS proposers (
  proposal_id TEXT, name TEXT, person_id TEXT, party_id TEXT, source TEXT,
  PRIMARY KEY (proposal_id, name));
CREATE TABLE IF NOT EXISTS topics (
  proposal_id TEXT, topic TEXT, is_main INTEGER, PRIMARY KEY (proposal_id, topic));
CREATE TABLE IF NOT EXISTS proposal_text (
  publication_id TEXT PRIMARY KEY, submitted_text TEXT, reasoning TEXT, signers TEXT);
CREATE TABLE IF NOT EXISTS measures (
  publication_id TEXT, measure_no INTEGER, kind TEXT, measure TEXT,
  PRIMARY KEY (publication_id, measure_no));
CREATE TABLE IF NOT EXISTS runs (
  finished TEXT, sessions TEXT, proposals INTEGER, new_proposals INTEGER, failed_texts INTEGER);
CREATE VIEW IF NOT EXISTS proposals_per_person AS
  SELECT p.person_id, MIN(p.name) AS name, o.submitted_session,
         COUNT(DISTINCT o.publication_id) AS proposals
  FROM proposers p JOIN proposals o ON o.proposal_id = p.proposal_id
  WHERE p.person_id IS NOT NULL
  GROUP BY p.person_id, o.submitted_session;
CREATE TABLE IF NOT EXISTS bills (
  publication_id TEXT PRIMARY KEY, reference TEXT, session TEXT, title TEXT, submitted TEXT,
  ministry TEXT, link TEXT, summary TEXT, is_budget INTEGER,
  case_id TEXT, committee TEXT, status INTEGER);
CREATE TABLE IF NOT EXISTS ministers (
  person_id TEXT PRIMARY KEY, ministry TEXT);
