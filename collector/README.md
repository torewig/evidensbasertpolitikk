# Storting collector

Collects representative proposals (Dokument 8) from the Storting's open data service into SQLite:
who proposed them, the reasoning, and each requested measure as its own row.
It does not rate evidence.

## Run

    Rscript collect.R                        # current session
    Rscript collect.R 2025-2026 2026-2027    # named sessions

Needs R 4.3 or later with dplyr, purrr, stringr, httr2, xml2, DBI, RSQLite (testthat for tests).
Set `STORTING_DATA` to choose where the database and original XML files are kept (default `data/`).
Documents already downloaded are not fetched again, so repeated runs are cheap.
The exit code is 1 if any text could not be collected.

Daily update with cron:

    15 6 * * * STORTING_DATA=/srv/storting Rscript /path/to/collect.R

## Tables

| Table | One row per |
| --- | --- |
| `people` | sitting representative or member of government |
| `proposals` | case; a combined law and decision proposal (LS) has two cases with the same `publication_id` |
| `proposers` | proposal and proposer; `source` is `title` when the service left out a person who is named in the title and signed the document |
| `measures` | requested measure; `kind` separates requests from legal text |
| `proposal_text` | document, with reasoning and signatures |
| `topics` | proposal and topic |
| `runs` | completed run |

`proposals_per_person` counts distinct documents, so LS proposals count once.

## Known limits

- Covers Dokument 8 only: no government bills, votes, party programmes or news.
- Withdrawn proposals are filed under another case type by the Storting and are not collected.
- `party_id` in `proposers` is the party the service reports at collection time.

Tests: `cd tests && Rscript test-parse.R`

Data: Stortinget, data.stortinget.no.
