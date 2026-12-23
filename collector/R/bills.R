# Government bills: the feed on regjeringen.no gives title, date, ministry and
# summary, the Storting service gives committee and status.
FEED <- "https://www.regjeringen.no/no/rss/Rss/2581966/"
MINISTRIES <- c(
  "Arbeids- og inkluderingsdepartementet" = 165, "Finansdepartementet" = 216,
  "Barne- og familiedepartementet" = 298, "Forsvarsdepartementet" = 380,
  "Helse- og omsorgsdepartementet" = 421, "Justis- og beredskapsdepartementet" = 463,
  "Kommunal- og distriktsdepartementet" = 504, "Kultur- og likestillingsdepartementet" = 545,
  "Kunnskapsdepartementet" = 586, "Landbruks- og matdepartementet" = 627,
  "Klima- og milj\u00f8departementet" = 668, "N\u00e6rings- og fiskeridepartementet" = 709,
  "Energidepartementet" = 750, "Samferdselsdepartementet" = 791, "Utenriksdepartementet" = 833)
BUDGET <- regex(str_c("statsbudsjett(et)? 20\\d\\d (under|$)", "saldering", "for budsjett", "tilleggsbevilg",
                      "endring\\w+ i statsbudsjettet", "statsbudsjettet$", "skatter og avgifter", "kommuneprop",
                      sep = "|"), ignore_case = TRUE)

parse_bill_reference <- function(x) {
  m <- str_match(x, "Prop\\. ?(\\d+) ([LS]+)\\b[^()]*\\((\\d{4})[-\u2013](\\d{4})\\)")
  tibble(reference = if_else(is.na(m[, 1]), NA_character_, str_glue("Prop. {m[, 2]} {m[, 3]} ({m[, 4]}\u2013{m[, 5]})")),
         session = str_c(m[, 4], "-", m[, 5]),
         publication_id = str_c("prop-", m[, 4], str_sub(m[, 5], 3, 4), "-",
                                str_pad(m[, 2], 3, pad = "0"), str_to_lower(m[, 3])))
}

fetch_feed <- function(owner = NULL) {
  request(FEED) |>
    req_url_query(documentType = "dokumenter/proposisjoner", owner = owner) |>
    req_user_agent("storting-collector (R/httr2)") |>
    req_throttle(rate = 2) |> req_timeout(60) |> req_retry(max_tries = 4) |>
    req_perform() |> resp_body_raw() |> read_xml()
}

parse_feed <- function(doc, ministry = NA_character_) {
  items <- xml_find_all(doc, "//item")
  field <- \(name) str_squish(xml_text(xml_find_first(items, name)))
  title <- field("title")
  bind_cols(parse_bill_reference(title), tibble(
    title = str_squish(str_remove(title, "^Prop\\.[^)]*\\)\\s*[-\u2013]?\\s*")),
    submitted = str_sub(field("*[local-name()='updated']"), 1, 10),
    ministry = ministry, link = str_remove(field("link"), "\\?.*$"), summary = field("description"))) |>
    filter(!is.na(publication_id))
}

# extra: bills the feed leaves out, added by hand. since: older bills are not stored.
fetch_bills <- function(extra = NULL, since = "2025-10-01") {
  by_ministry <- imap(MINISTRIES, \(id, name) parse_feed(fetch_feed(id), name)) |> list_rbind()
  # The feed without a ministry also holds bills from ministries missing above
  bind_rows(by_ministry, parse_feed(fetch_feed()), extra) |>
    filter(submitted >= since) |>
    arrange(is.na(ministry)) |> distinct(publication_id, .keep_all = TRUE) |>
    mutate(is_budget = as.integer(str_detect(title, BUDGET)))
}

# A bill with both law and consent parts can be two cases; the law part comes first
parse_bill_cases <- function(cases) {
  map(cases, \(x) bind_cols(parse_bill_reference(x$henvisning %||% NA_character_), tibble(
    case_id = as.character(x$id), committee = x$komite$navn %||% NA_character_,
    status = as.integer(x$status), type = as.integer(x$type)))) |>
    list_rbind() |>
    filter(!is.na(publication_id)) |>
    arrange(publication_id, desc(type), case_id) |>
    distinct(publication_id, .keep_all = TRUE) |>
    select(publication_id, case_id, committee, status)
}
