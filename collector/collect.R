# Usage: Rscript collect.R [session ...]   e.g. Rscript collect.R 2025-2026 2026-2027
# Without arguments, the current session is collected.
suppressPackageStartupMessages({
  library(dplyr); library(purrr); library(stringr); library(httr2)
  library(xml2); library(DBI)
})
here <- dirname(sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE)))
source(file.path(here, "R", "functions.R"))

data_dir <- Sys.getenv("STORTING_DATA", file.path(here, "data"))
raw_dir <- file.path(data_dir, "raw")
dir.create(raw_dir, recursive = TRUE, showWarnings = FALSE)

con <- dbConnect(RSQLite::SQLite(), file.path(data_dir, "storting.sqlite"))
schema <- readLines(file.path(here, "schema.sql")) |> str_c(collapse = "\n")
str_split_1(schema, ";") |> str_squish() |> discard(\(s) s == "") |>
  walk(\(s) dbExecute(con, s))

sessions <- commandArgs(TRUE)
if (length(sessions) == 0) sessions <- get_json("sesjoner")$innevaerende_sesjon$id

people <- bind_rows(
  get_json("dagensrepresentanter")$dagensrepresentanter_liste |> parse_people("representative"),
  get_json("regjering")$regjeringsmedlemmer_liste |> parse_people("government")
) |>
  distinct(person_id, .keep_all = TRUE) |>
  mutate(last_seen = format(Sys.Date()))
stopifnot(nrow(people) > 150)

cases <- map(sessions, \(s) get_json("saker", sesjonid = s)$saker_liste) |>
  list_flatten() |>
  (\(x) x[!duplicated(map_chr(x, \(c) as.character(c$id)))])()

proposals <- parse_proposals(cases)
known <- dbGetQuery(con, "SELECT proposal_id FROM proposals")$proposal_id

dbWithTransaction(con, {
  upsert(con, "people", people)
  upsert(con, "proposals", proposals)
  replace_children(con, "proposers", parse_proposers(cases, people), "proposal_id", proposals$proposal_id)
  replace_children(con, "topics", parse_topics(cases), "proposal_id", proposals$proposal_id)
})

n_new <- length(setdiff(proposals$proposal_id, known))
failed <- 0L
walk(na.omit(unique(proposals$publication_id)), \(id) {
  tryCatch({
    parsed <- fetch_publication(id, raw_dir) |> parse_publication(id)
    dbWithTransaction(con, {
      upsert(con, "proposal_text", parsed$text)
      replace_children(con, "measures", parsed$measures, "publication_id", id)
    })
  }, error = \(e) {
    failed <<- failed + 1L
    message("Text not collected for ", id, ": ", conditionMessage(e))
  })
})

# A name found only in the title is kept only if the person also signed the document
invisible(dbExecute(con, "
  DELETE FROM proposers WHERE source = 'title' AND EXISTS (
    SELECT 1 FROM proposals o JOIN proposal_text t ON t.publication_id = o.publication_id
    WHERE o.proposal_id = proposers.proposal_id AND instr(t.signers, proposers.name) = 0)"))

run <- tibble(
  finished = format(Sys.time(), "%Y-%m-%dT%H:%M:%S%z"),
  sessions = str_c(sessions, collapse = " "),
  proposals = nrow(proposals),
  new_proposals = n_new,
  failed_texts = failed
)
invisible(dbAppendTable(con, "runs", run))
invisible(dbDisconnect(con))
message(str_glue("{run$proposals} proposals, {run$new_proposals} new, {failed} texts failed"))
if (failed > 0) quit(status = 1)
