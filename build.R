# Builds the website from the collector's database.
# Usage: Rscript build.R
# Earlier parliamentary terms are finished and have their own data, ratings and output:
#   TERM_ID=2021-2025 Rscript build.R
suppressPackageStartupMessages({
  library(dplyr); library(purrr); library(stringr); library(DBI); library(jsonlite)
})
# Scheduled jobs often start without a UTF-8 locale
invisible(Sys.setlocale("LC_CTYPE", "C.UTF-8"))

here <- dirname(sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE)))
earlier_terms <- list("2021-2025" = c(from = "2021-10-01", to = "2025-09-30"))
term <- Sys.getenv("TERM_ID")
stopifnot(term %in% c("", names(earlier_terms)))
data_dir <- Sys.getenv("STORTING_DATA", file.path(here, "collector", if (term == "") "data" else str_c("data-", term)))
site_dir <- Sys.getenv("SITE_DIR", file.path(here, "site"))
out_dir <- file.path(site_dir, "data", term)
ratings_dir <- Sys.getenv("RATINGS_DIR", file.path(here, "ratings", term))
# The parliamentary term began in October 2025; only proposals from then on are rated
rated_from <- if (term == "") Sys.getenv("RATED_FROM", "2025-10-01") else earlier_terms[[term]][["from"]]
rated_to <- if (term == "") NA else earlier_terms[[term]][["to"]]
source(file.path(here, "index.R"), encoding = "UTF-8")

months <- c("januar", "februar", "mars", "april", "mai", "juni", "juli",
            "august", "september", "oktober", "november", "desember")
parse_date <- function(x) {
  m <- str_match(x, "(\\d{1,2}) ?\\. (\\w+) (\\d{4})")
  if_else(is.na(m[, 1]), NA_character_,
          sprintf("%s-%02d-%02d", m[, 4], match(m[, 3], months), as.integer(m[, 2])))
}
tidy_title <- function(x) {
  x |>
    str_remove("\\s*\\((Lov|S)-delen\\)") |>
    str_remove("^Representantforslag (om|fr\u00e5|fra) ") |>
    str_remove("\\.$") |>
    (\(s) str_c(str_to_upper(str_sub(s, 1, 1)), str_sub(s, 2)))()
}
# Page addresses only allow ASCII letters, digits and hyphens
slug <- function(x) str_replace_all(x, c("\u00c5" = "AA", "\u00c6" = "AE", "\u00d8" = "OE", "[^A-Za-z0-9-]" = "-"))
write_records <- function(data, name) {
  rows <- map_chr(transpose(data), \(r) toJSON(r, auto_unbox = TRUE, null = "null", na = "null"))
  writeLines(str_c("[\n", str_c(rows, collapse = ",\n"), "\n]"),
             file.path(out_dir, name), useBytes = TRUE)
}
read_ratings <- function(name, sep) {
  lines <- readLines(file.path(ratings_dir, name), encoding = "UTF-8", warn = FALSE) |>
    str_remove("^\ufeff")
  read.csv(text = lines, sep = sep, colClasses = "character", na.strings = "") |> as_tibble()
}

con <- dbConnect(RSQLite::SQLite(), file.path(data_dir, "storting.sqlite"))
tables <- c("people", "proposals", "proposers", "topics", "proposal_text", "measures", "runs", "bills", "ministers") |>
  set_names() |>
  map(\(t) as_tibble(dbReadTable(con, t)))
dbDisconnect(con)

# People stay in the database after they leave; only show those seen in the latest run
people <- tables$people |>
  filter(last_seen == max(last_seen)) |>
  mutate(slug = slug(person_id))
stopifnot(!anyDuplicated(people$slug))

cases <- tables$proposals |>
  filter(!is.na(publication_id)) |>
  arrange(publication_id, proposal_id)
topics <- tables$topics |> inner_join(cases |> select(proposal_id, publication_id), by = "proposal_id")
main_topics <- topics |> filter(is_main == 1) |> distinct(publication_id, topic)
proposers <- tables$proposers |>
  inner_join(cases |> select(proposal_id, publication_id), by = "proposal_id") |>
  distinct(publication_id, name, .keep_all = TRUE) |>
  left_join(people |> select(person_id, slug), by = "person_id")
# Budget bills hold hundreds of appropriations and are left out
bills <- tables$bills |> filter(is_budget == 0, submitted >= rated_from)
# The government's bills are split into measures by hand; a new bill waits as one measure
bill_measures <- read_ratings("government-measures.csv", ",") |>
  mutate(measure_no = as.integer(measure_no), kind = "request")
new_bills <- bills |> anti_join(bill_measures, by = "publication_id") |>
  transmute(publication_id, measure_no = 1L, kind = "request", measure = title)
measures <- bind_rows(
  tables$measures |> semi_join(cases, by = "publication_id"),
  bill_measures |> semi_join(bills, by = "publication_id"), new_bills) |>
  arrange(publication_id, measure_no)

ratings <- read_ratings("ai-ratings.csv", ",") |> mutate(measure_no = as.integer(measure_no))
assessments <- read_ratings("ai-assessments.csv", ",")
thorough <- read_ratings("thorough-searches.csv", ",") |> mutate(searches = as.integer(searches))
recheck <- read_ratings("recheck.csv", ",") |> mutate(across(ends_with("level"), as.integer))
sources <- read_ratings("sources.csv", ",") |> mutate(level = as.integer(level))
# Best design behind each assessment: 1 is randomised, 4 descriptive, 0 unclear
best_level <- assessments |>
  select(assessment, dois) |>
  tidyr::separate_longer_delim(dois, " ") |>
  inner_join(sources |> filter(level > 0), by = c(dois = "doi")) |>
  summarise(best = min(level), .by = assessment)
cited <- str_split(na.omit(assessments$dois), " ") |> unlist() |> unique()
stopifnot(
  !anyDuplicated(ratings[c("publication_id", "measure_no")]),
  !anyDuplicated(assessments$assessment),
  !anyDuplicated(recheck$assessment),
  all(recheck$assessment %in% assessments$assessment),
  !anyDuplicated(thorough$assessment),
  all(thorough$assessment %in% assessments$assessment),
  !anyNA(thorough$blind_direction),
  nrow(anti_join(ratings, measures, by = c("publication_id", "measure_no"))) == 0,
  all(ratings$outcome %in% c("assessed", "not ratable")),
  all(ratings$assessment[ratings$outcome == "assessed"] %in% assessments$assessment),
  !anyNA(ratings$reason_not_ratable[ratings$outcome == "not ratable"]),
  all(assessments$direction %in% c("Supports", "Mixed", "Contradicts", "Too little evidence")),
  # A direction needs both a strength and at least one source
  !anyNA(assessments$strength[assessments$direction != "Too little evidence"]),
  !anyNA(assessments$dois[assessments$direction != "Too little evidence"]),
  all(cited %in% sources$doi),
  all(sources$level %in% 0:4),
  !anyNA(sources[c("authors_full", "year", "title", "journal", "field", "verified_in")]),
  # Descriptive or unclear studies alone cannot carry a direction
  assessments |> filter(direction != "Too little evidence") |>
    left_join(best_level, by = "assessment") |> pull(best) |> (\(b) !anyNA(b) && all(b <= 3))()
)

state_name <- function(status) {
  recode(as.character(status), "1" = "decided", "2" = "in committee", "3" = "received",
         "5" = "withdrawn", .default = "unknown", .missing = "unknown")
}
# Two ministers can share a ministry; both are then listed
ministers <- tables$ministers |> inner_join(people |> select(person_id, slug), by = "person_id")

measure_records <- function(id, in_scope) {
  measures |> filter(publication_id == id) |>
    left_join(ratings, by = c("publication_id", "measure_no")) |>
    left_join(assessments |> select(assessment, direction), by = "assessment") |>
    pmap(\(measure_no, kind, measure, outcome, reason_not_ratable, aim, assessment,
           transferability, direction, ...) {
      out <- list(no = measure_no, kind = kind, text = measure,
                  status = if (!in_scope) "outside" else if (is.na(outcome)) "waiting" else outcome)
      if (out$status == "assessed") {
        out <- c(out, list(aim = aim, assessment = assessment, direction = direction,
                           transferability = transferability))
      }
      if (out$status == "not ratable") out$reason <- reason_not_ratable
      out
    })
}

# Policy areas follow the committees. The transport committee has had two names this term.
area_names <- c(
  "Arbeids- og sosialkomiteen" = "Arbeid og sosiale saker", "Energi- og milj\u00f8komiteen" = "Energi, klima og milj\u00f8",
  "Familie- og kulturkomiteen" = "Familie og kultur", "Finanskomiteen" = "Skatt og \u00f8konomi",
  "Helse- og omsorgskomiteen" = "Helse og omsorg", "Justiskomiteen" = "Justis og innvandring",
  "Kommunal- og forvaltningskomiteen" = "Kommune og forvaltning", "N\u00e6ringskomiteen" = "N\u00e6ringsliv",
  "Samferdselskomiteen" = "Samferdsel og kommunikasjon", "Transport- og kommunikasjonskomiteen" = "Samferdsel og kommunikasjon",
  "Utdannings- og forskningskomiteen" = "Utdanning og forskning", "Utenriks- og forsvarskomiteen" = "Utenriks og forsvar")

proposals <- cases |>
  distinct(publication_id, .keep_all = TRUE) |>
  left_join(tables$proposal_text |> select(publication_id, submitted_text), by = "publication_id") |>
  transmute(
    id = publication_id, case = proposal_id, title = tidy_title(short_title), reference,
    sender = "representatives", session = submitted_session, date = parse_date(submitted_text), committee,
    state = state_name(status),
    topics = map(publication_id, \(i) as.list(main_topics$topic[main_topics$publication_id == i])),
    proposers = map(publication_id, \(i) proposers |> filter(publication_id == i) |>
                      transmute(name, party = party_id, slug) |> transpose())
  ) |>
  # A date before the session opened is a wrong year in the source document
  mutate(date_fixed = date < str_c(str_sub(session, 1, 4), "-09-01"),
         date = if_else(date_fixed, str_c(as.integer(str_sub(session, 1, 4)) + (str_sub(date, 6, 7) < "09"), str_sub(date, 5)), date),
         measures = map2(id, date >= rated_from, measure_records)) |>
  bind_rows(bills |> transmute(
    id = publication_id, case = case_id, title = str_c(str_to_upper(str_sub(title, 1, 1)), str_sub(title, 2)),
    reference, sender = "government", session, date = submitted, committee, state = state_name(status),
    topics = list(list()), proposers = list(list()), ministry, link = na_if(link, ""),
    ministers = map(ministry, \(m) as.list(ministers$slug[ministers$ministry %in% m])), date_fixed = FALSE,
    measures = map(publication_id, measure_records, in_scope = TRUE))) |>
  arrange(desc(date), desc(id)) |>
  mutate(area = unname(area_names[committee]))
stopifnot(!anyDuplicated(proposals$id), !anyNA(proposals$date))

dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)
invisible(file.copy(list.files(file.path(here, "web"), full.names = TRUE), site_dir,
                    recursive = TRUE, overwrite = TRUE))

write_records(proposals, "proposals.json")
write_records(people |> transmute(slug, first = first_name, last = last_name, party = party_id,
                                  county, role, title), "people.json")
write_records(tables$proposal_text |> semi_join(cases, by = "publication_id") |>
                transmute(id = publication_id, text = reasoning) |>
                bind_rows(bills |> transmute(id = publication_id, text = summary)), "reasoning.json")
changed <- thorough |> inner_join(assessments |> select(assessment, direction), by = "assessment") |>
  filter(old_direction != direction) |> select(assessment, recheck_before = old_direction)
write_records(assessments |> left_join(changed, by = "assessment") |> left_join(thorough |> select(assessment, searches), by = "assessment") |> mutate(dois = map(dois, \(d) if (is.na(d)) list() else as.list(str_split_1(d, " ")))) |>
                select(id = assessment, direction, strength, basis, dois, before = direction_before,
                       note = hierarchy_note, check = check_note,
                       recheck_before, searches), "assessments.json")
write_records(sources, "sources.json")
# Files written by earlier versions of this script
invisible(file.remove(list.files(out_dir, "^test-.*json$", full.names = TRUE)))

# Evidence index
last_run <- tables$runs |> slice_max(finished, n = 1, with_ties = FALSE)
index_measures <- proposals |>
  transmute(id, date, sender, area, parties = map(proposers, \(x) unique(map_chr(x, "party", .default = NA_character_))),
            measure = map(measures, \(m) tibble(status = map_chr(m, "status"),
                                                direction = map_chr(m, "direction", .default = NA),
                                                assessment = map_chr(m, "assessment", .default = NA)))) |>
  tidyr::unnest(measure) |>
  left_join(best_level |> rename(level = best), by = "assessment")
index_end <- if (is.na(rated_to)) substr(last_run$finished, 1, 10) else rated_to
index <- evidence_index(index_measures, recheck, index_end, rated_from)
writeLines(toJSON(index, auto_unbox = TRUE, na = "null", digits = 4), file.path(out_dir, "index.json"))
# The weekly rating run sets this; ordinary builds leave the history alone
if (Sys.getenv("RECORD_INDEX") == "1") {
  message(record_index(index, file.path(ratings_dir, "index-history.csv")), " weeks added to the index history")
}
meta <- list(collected = last_run$finished, failed_texts = last_run$failed_texts,
             people_seen = max(tables$people$last_seen), rated_from = rated_from,
             rated_to = rated_to)
writeLines(toJSON(meta, auto_unbox = TRUE, na = "null"), file.path(out_dir, "meta.json"))
message(str_glue("{nrow(proposals)} proposals, {nrow(measures)} measures, {nrow(people)} people, ",
                 "{nrow(ratings)} measures assessed"))
