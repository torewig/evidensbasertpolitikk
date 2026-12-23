# Looks up DOIs in Crossref and OpenAlex and prints what the two registers say,
# so that every reference is checked before it goes into ratings/sources.csv.
# Usage: Rscript tools/check-references.R 10.1086/726433 [more DOIs]
#        Rscript tools/check-references.R --all   (every row in sources.csv)
suppressPackageStartupMessages({library(purrr); library(stringr); library(httr2)})
invisible(Sys.setlocale("LC_CTYPE", "C.UTF-8"))
here <- dirname(sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE)))
sources <- read.csv(file.path(here, "..", "ratings", "sources.csv"), fileEncoding = "UTF-8-BOM", colClasses = "character")
dois <- commandArgs(TRUE)
if (identical(dois, "--all")) dois <- sources$doi

lookup <- function(url) {
  response <- request(url) |> req_retry(max_tries = 8) |> req_throttle(rate = 1) |>
    req_error(is_error = \(r) !resp_status(r) %in% c(200, 404)) |> req_perform()
  if (resp_status(response) == 404) NULL else resp_body_json(response)
}
abstract <- function(index) {
  if (is.null(index)) return("NO ABSTRACT")
  words <- rep(names(index), lengths(index))
  str_c(words[order(unlist(index))], collapse = " ")
}
first <- \(x) as.character(unlist(x)[1] %||% "") |> str_replace_na("")
plain <- \(x) x |> str_to_lower() |> str_replace_all("[^a-z0-9]+", " ") |> str_squish()

problems <- 0
for (doi in dois) {
  crossref <- lookup(str_c("https://api.crossref.org/works/", URLencode(doi, reserved = TRUE)))$message
  openalex <- lookup(str_c("https://api.openalex.org/works/doi:", URLencode(doi, reserved = TRUE)))
  known <- sources[sources$doi == doi, ]
  title <- crossref$title[[1]] %||% openalex$title %||% ""
  updates <- map_chr(crossref$`updated-by` %||% list(), \(u) str_c(u$type, " ", u$DOI))
  notes <- c(
    if (is.null(crossref) && is.null(openalex)) "NOT FOUND",
    if (isTRUE(openalex$is_retracted)) "RETRACTED",
    if (length(updates)) str_c("UPDATED: ", str_c(updates, collapse = ", ")),
    if (nrow(known) && !str_starts(plain(known$title), fixed(str_sub(plain(title), 1, 40)))) "TITLE DIFFERS",
    if (nrow(known) && !is.null(crossref) && !known$year %in% unlist(map(
      crossref[c("issued", "published-print", "published-online")], \(d) d$`date-parts`[[1]][[1]]))) "YEAR DIFFERS"
  )
  problems <- problems + length(notes)
  authors <- map_chr(crossref$author %||% list(), \(a) str_c(a$family %||% a$name %||% "?", ", ", a$given %||% ""))
  if (!length(authors)) authors <- map_chr(openalex$authorships %||% list(), \(a) a$author$display_name)
  cat("\n", doi, if (length(notes)) str_c(" [", str_c(notes, collapse = "; "), "]"), "\n",
      str_c(authors, collapse = "; "), " (", unlist(crossref$issued$`date-parts`)[1] %||% openalex$publication_year, ") ", title, "\n",
      first(crossref$`container-title`), " ", first(crossref$volume), "(", first(crossref$issue), "):",
      first(crossref$page %||% crossref$`article-number`), "\n",
      "Crossref: ", !is.null(crossref), ", OpenAlex: ", !is.null(openalex), "\n", sep = "")
  if (length(dois) <= 20) cat(abstract(openalex$abstract_inverted_index), "\n")
}
cat("\n", length(dois), " references looked up, ", problems, " notes\n", sep = "")
