base_url <- "https://data.stortinget.no/eksport"

`%||%` <- function(x, y) if (is.null(x) || length(x) == 0) y else x

request_storting <- function(endpoint, ...) {
  request(base_url) |>
    req_url_path_append(endpoint) |>
    req_url_query(...) |>
    req_user_agent("storting-collector (R/httr2)") |>
    req_throttle(rate = 2) |>
    req_timeout(60) |>
    req_retry(max_tries = 4)
}

get_json <- function(endpoint, ...) {
  request_storting(endpoint, ..., format = "json") |>
    req_perform() |>
    resp_body_json()
}

parse_api_date <- function(x) {
  if (is.null(x)) return(NA_character_)
  ms <- as.numeric(str_match(x, "Date\\((-?\\d+)")[, 2])
  format(as.POSIXct(ms / 1000, origin = "1970-01-01", tz = "Europe/Oslo"), "%Y-%m-%d")
}

parse_people <- function(people, role) {
  map(people, \(p) tibble(
    person_id = p$id,
    first_name = p$fornavn,
    last_name = p$etternavn,
    party_id = p$parti$id %||% NA_character_,
    county = p$fylke$navn %||% NA_character_,
    role = role,
    title = p$tittel %||% NA_character_
  )) |> list_rbind()
}

# The session in the reference is when the proposal was submitted. The session
# list can also contain proposals carried over from the year before.
parse_reference <- function(x) {
  m <- str_match(x, "Dokument 8:(\\d+) ([A-Z]+) \\((\\d{4})[-\u2013](\\d{4})\\)")
  tibble(
    reference = m[, 1],
    submitted_session = if_else(is.na(m[, 1]), NA_character_, str_c(m[, 4], "-", m[, 5])),
    publication_id = if_else(
      is.na(m[, 1]), NA_character_,
      str_c("dok8-", m[, 4], str_sub(m[, 5], 3, 4), "-",
            str_pad(m[, 2], 3, pad = "0"), str_to_lower(m[, 3]))
    )
  )
}

parse_proposals <- function(cases) {
  cases |>
    keep(\(x) identical(as.integer(x$dokumentgruppe), 4L)) |>
    map(\(x) bind_cols(
      tibble(
        proposal_id = as.character(x$id),
        title = x$tittel,
        short_title = x$korttittel %||% NA_character_,
        committee = x$komite$navn %||% NA_character_,
        status = as.integer(x$status %||% NA),
        updated = parse_api_date(x$sist_oppdatert_dato)
      ),
      parse_reference(x$henvisning %||% NA_character_)
    )) |> list_rbind()
}

parse_topics <- function(cases) {
  cases |>
    keep(\(x) identical(as.integer(x$dokumentgruppe), 4L)) |>
    map(\(x) map(x$emne_liste %||% list(), \(t) tibble(
      proposal_id = as.character(x$id),
      topic = t$navn,
      is_main = as.integer(isTRUE(t$er_hovedemne))
    )) |> list_rbind()) |>
    list_rbind() |>
    distinct(proposal_id, topic, .keep_all = TRUE)
}

names_in_title <- function(title) {
  names <- str_match(title, "stortingsrepresentant(?:en|ene)?\\s+(.+?)\\s+om\\s")[, 2]
  if (is.na(names)) return(NA_character_)
  names |>
    str_split_1(",\\s*|\\s+og\\s+") |>
    str_squish()
}


parse_proposers <- function(cases, people) {
  # Includes proposers listed on other proposals, to cover substitutes and former members
  lookup <- map(cases, \(x) parse_people(x$forslagstiller_liste %||% list(), "proposer")) |>
    list_rbind() |>
    bind_rows(people) |>
    mutate(name = str_c(first_name, " ", last_name))
  cases |>
    keep(\(x) identical(as.integer(x$dokumentgruppe), 4L)) |>
    map(\(x) {
      pid <- as.character(x$id)
      listed <- parse_people(x$forslagstiller_liste %||% list(), "proposer")
      api <- if (nrow(listed) == 0) NULL else listed |>
        transmute(proposal_id = pid, person_id, name = str_c(first_name, " ", last_name),
                  party_id, source = "api")
      # The service sometimes omits proposers who are named in the title
      in_title <- names_in_title(x$tittel)
      if (anyNA(in_title) || length(in_title) <= nrow(listed)) return(api)
      missing <- tibble(proposal_id = pid, name = setdiff(in_title, api$name)) |>
        left_join(lookup |> distinct(name, .keep_all = TRUE) |>
                    select(name, person_id, party_id), by = "name") |>
        mutate(source = "title")
      bind_rows(api, missing)
    }) |> list_rbind()
}

fetch_publication <- function(publication_id, raw_dir) {
  path <- file.path(raw_dir, str_c(publication_id, ".xml"))
  if (!file.exists(path)) {
    body <- request_storting("publikasjon", publikasjonid = publication_id) |>
      req_perform() |>
      resp_body_raw()
    read_xml(body)
    writeBin(body, path)
  }
  path
}

node_text <- function(nodes) str_squish(xml_text(nodes))

# Separates requests to the government ("Stortinget ber regjeringen ...") from
# legal text. Legal text is kept as one row, because its paragraphs only make
# sense together.
parse_measures <- function(doc, is_law) {
  empty <- tibble(kind = character(), measure = character())
  root <- xml_find_first(doc, "//ForslagTilVedtak")
  if (is.na(root)) return(empty)
  strip_number <- \(x) str_remove(x, "^\\d+\\.\\s+")
  points <- xml_find_all(root, ".//Liste[not(ancestor::Liste)]/Pkt")
  paragraphs <- xml_find_all(root, ".//A[not(ancestor::A)]")
  legal_edit <- any(str_detect(node_text(paragraphs), "gjøres? følgende endring|vert gjort følgj?ande endring"))

  if (is_law || legal_edit) {
    in_point <- xml_find_lgl(paragraphs, "boolean(ancestor::Pkt)")
    texts <- strip_number(c(node_text(points), node_text(paragraphs[!in_point])))
    requests <- texts[str_detect(texts, "^Stortinget (ber|bed)")]
    blocks <- strip_number(node_text(paragraphs))
    legal <- blocks[!map_lgl(blocks, \(b) any(str_detect(requests, fixed(b))))]
    return(bind_rows(
      tibble(kind = "request", measure = requests),
      if (length(legal) > 0) tibble(kind = "legal_text", measure = str_c(legal, collapse = "\n"))
    ) |> filter(measure != ""))
  }
  if (length(points) == 0) {
    return(tibble(kind = "request", measure = strip_number(node_text(paragraphs))) |>
             filter(measure != ""))
  }
  # Some lists continue a lead-in sentence, which each point needs to be readable
  measures <- strip_number(node_text(points))
  lead <- node_text(xml_find_first(points, "../preceding-sibling::A[1]"))
  continues <- str_detect(measures, "^[[:lower:]]") & !is.na(lead)
  measures[continues] <- str_c(str_remove(lead[continues], ":$"), " ", measures[continues])
  tibble(kind = "request", measure = measures) |> filter(measure != "")
}

parse_publication <- function(path, publication_id) {
  doc <- read_xml(path)
  measures <- parse_measures(doc, is_law = str_detect(publication_id, "l$|ls$"))
  list(
    text = tibble(
      publication_id = publication_id,
      submitted_text = node_text(xml_find_first(doc, "//Sign/Dato")),
      reasoning = str_c(node_text(xml_find_all(
        doc, "//Hovedseksjon//*[self::A or self::Tittel][not(ancestor::A)]")), collapse = "\n"),
      signers = str_c(node_text(xml_find_all(doc, "//Signtab//entry")), collapse = "; ")
    ),
    measures = measures |>
      mutate(publication_id = publication_id, measure_no = row_number(), .before = 1)
  )
}

upsert <- function(con, table, data) {
  if (is.null(data) || nrow(data) == 0) return(invisible(0L))
  key <- dbGetQuery(con, str_glue("PRAGMA table_info({table})")) |>
    filter(pk > 0) |> pull(name)
  cols <- names(data)
  rest <- setdiff(cols, key)
  action <- if (length(rest) == 0) "NOTHING" else
    str_c("UPDATE SET ", str_c(rest, " = excluded.", rest, collapse = ", "))
  sql <- str_glue(
    "INSERT INTO {table} ({str_c(cols, collapse = ', ')}) ",
    "VALUES ({str_c(rep('?', length(cols)), collapse = ', ')}) ",
    "ON CONFLICT ({str_c(key, collapse = ', ')}) DO {action}")
  invisible(dbExecute(con, sql, params = unname(as.list(data))))
}

# Replace all child rows of the given parents, so removed rows do not linger
replace_children <- function(con, table, data, parent, ids) {
  dbExecute(con, str_glue("DELETE FROM {table} WHERE {parent} = ?"), params = list(unique(ids)))
  if (!is.null(data) && nrow(data) > 0) dbAppendTable(con, table, data)
  invisible(NULL)
}
