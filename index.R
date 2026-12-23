# The evidence index. build.R sources this file; the rule is explained on the Method page.
# Raise INDEX_VERSION when the points, windows or thresholds change.
# Version 1 covered representatives only, over the last 52 weeks. Version 2 adds the
# government's bills and covers the whole parliamentary term.
INDEX_VERSION <- 2L
TREND_WEEKS <- 12
MIN_MEASURES <- 30
MIN_PROPOSALS <- 10
MIN_GROUP <- 20

evidence_points <- function(direction, level) {
  weight <- c(1, 0.8, 0.6)[level]
  case_when(direction == "Supports" ~ weight, direction == "Mixed" ~ weight / 2, .default = 0)
}

# Whole proposals are resampled, because measures in the same proposal are related
index_interval <- function(points, n, draws = 2000, seed = 2026) {
  if (length(n) < 2) return(c(NA_real_, NA_real_))
  set.seed(seed)
  times <- rmultinom(draws, length(n), rep(1, length(n)))
  unname(quantile(100 * colSums(times * points) / colSums(times * n), c(0.025, 0.975)))
}

summarise_index <- function(rated) {
  by_proposal <- rated |> summarise(points = sum(points), n = n(), .by = id)
  known <- rated |> filter(direction != "Too little evidence")
  interval <- index_interval(by_proposal$points, by_proposal$n)
  tibble(index = 100 * mean(rated$points), low = interval[1], high = interval[2],
         measures = nrow(rated), proposals = nrow(by_proposal),
         supports = sum(rated$direction == "Supports"), mixed = sum(rated$direction == "Mixed"),
         contradicts = sum(rated$direction == "Contradicts"),
         too_little = sum(rated$direction == "Too little evidence"),
         index_known = if (nrow(known)) 100 * mean(known$points) else NA_real_,
         index_equal = 100 * mean(sign(rated$points) * if_else(rated$direction == "Mixed", 0.5, 1)))
}

last_sunday <- function(date) date - as.integer(format(date, "%u")) %% 7

# measures: one row per measure with id, date, sender, committee, parties (list), status, direction, level
evidence_index <- function(measures, collected, rated_from) {
  measures <- measures |> mutate(date = as.Date(date)) |> filter(status != "outside")
  rated <- measures |> filter(status == "assessed") |> mutate(points = evidence_points(direction, level))
  # A week counts once everything submitted up to then has been assessed
  waiting <- measures$date[measures$status == "waiting"]
  week <- last_sunday(as.Date(collected))
  if (length(waiting)) week <- min(week, last_sunday(min(waiting) - 1))
  window <- function(end, weeks) rated |> filter(date > end - 7 * weeks, date <= end)

  current <- rated |> filter(date >= as.Date(rated_from), date <= week)
  first_week <- last_sunday(as.Date(rated_from) + 7 * TREND_WEEKS + 5)
  ends <- if (first_week <= week) as.list(seq(first_week, week, by = 7)) else list()
  trend <- ends |>
    map(\(w) {
      rows <- window(w, TREND_WEEKS)
      if (nrow(rows) < MIN_MEASURES || n_distinct(rows$id) < MIN_PROPOSALS) {
        return(tibble(week = format(w), measures = nrow(rows), proposals = n_distinct(rows$id)))
      }
      summarise_index(rows) |> mutate(week = format(w), .before = 1)
    }) |>
    list_rbind()
  groups <- function(rows, name) {
    rows |> filter(!is.na(.data[[name]])) |> group_by(group = .data[[name]]) |>
      group_modify(\(d, key) if (nrow(d) >= MIN_GROUP) summarise_index(d) else
        tibble(measures = nrow(d), proposals = n_distinct(d$id))) |>
      ungroup()
  }
  list(version = INDEX_VERSION, week = format(week), from = rated_from, trend_weeks = TREND_WEEKS,
       min_group = MIN_GROUP, headline = summarise_index(current), trend = trend,
       senders = groups(current, "sender"),
       committees = groups(current, "committee"),
       parties = groups(current |> tidyr::unnest_longer(parties), "parties"))
}

# Keeps the first value computed for each week and method version, so that later
# changes in ratings or method are not mistaken for change in politics
record_index <- function(index, path, today = Sys.Date()) {
  old <- if (file.exists(path)) read.csv(path) else NULL
  if (!"index" %in% names(index$trend)) return(0L)
  version <- index$version
  new <- index$trend |> filter(!is.na(.data$index)) |>
    transmute(version = .env$version, week, trend_index = round(.data$index, 2), low = round(low, 2),
              high = round(high, 2), measures, proposals, too_little, computed = format(today),
              afterwards = as.Date(week) < today - 8)
  latest <- new$week == index$week
  new$headline_index <- if_else(latest, round(index$headline$index, 2), NA_real_)
  if (!is.null(old)) new <- new |> anti_join(old, by = c("version", "week"))
  if (nrow(new)) write.csv(bind_rows(old, new), path, row.names = FALSE, na = "", quote = FALSE)
  nrow(new)
}
