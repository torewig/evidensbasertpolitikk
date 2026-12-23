# The evidence index. build.R sources this file; the rule is explained on the Method page.
# Raise INDEX_VERSION when the points, windows or thresholds change.
# Version 1 covered representatives only, over the last 52 weeks. Version 2 adds the
# government's bills and covers the whole parliamentary term. Version 3 keeps the index
# but widens the interval with simulated errors in the ratings.
INDEX_VERSION <- 3L
DRAWS <- 2000
TREND_WEEKS <- 12
MIN_MEASURES <- 30
MIN_PROPOSALS <- 10
MIN_GROUP <- 20

evidence_points <- function(direction, level) {
  weight <- c(1, 0.8, 0.6)[level]
  case_when(direction == "Supports" ~ weight, direction == "Mixed" ~ weight / 2, .default = 0)
}

# Error rates come from ratings that were made again without seeing the first answer
# (ratings/recheck.csv). The prior is worth one observation, split evenly.
error_counts <- function(recheck) {
  known <- recheck |> filter(old_direction != "Too little evidence")
  kept <- known |> filter(new_direction != "Too little evidence")
  found <- recheck |> filter(old_direction == "Too little evidence")
  list(missed = c(stay = sum(found$new_direction == "Too little evidence"),
                  Supports = sum(found$new_direction == "Supports"),
                  Mixed = sum(found$new_direction == "Mixed"),
                  Contradicts = sum(found$new_direction == "Contradicts")),
       wrong = c(stay = sum(known$new_direction == known$old_direction),
                 step = sum(kept$new_direction != kept$old_direction),
                 lost = sum(known$new_direction == "Too little evidence")),
       level = c(stay = sum(kept$new_level == kept$old_level), moved = sum(kept$new_level != kept$old_level)))
}

draw_rates <- function(counts, draws, scale) {
  gammas <- map(counts + 1 / length(counts), \(k) rgamma(draws, k)) |> do.call(what = rbind)
  rates <- sweep(gammas, 2, colSums(gammas), "/")
  change <- 1 - rates[1, ]
  scaled <- pmin(1, change * scale)
  rates[-1, ] <- sweep(rates[-1, , drop = FALSE], 2, scaled / pmax(change, 1e-12), "*")
  rates[1, ] <- 1 - scaled
  rates
}

# One row per assessment, one column per draw: the points it would get if the errors in that
# draw had been made. The rates are shared within a draw, so errors do not average out.
simulate_points <- function(assessments, recheck, draws = DRAWS, scale = 1, seed = 2026) {
  set.seed(seed)
  counts <- error_counts(recheck)
  missed <- draw_rates(counts$missed, draws, scale)
  wrong <- draw_rates(counts$wrong, draws, scale)
  moved <- draw_rates(counts$level, draws, scale)[2, ]
  levels <- assessments$level[assessments$direction != "Too little evidence"]
  points <- pmap(assessments, \(assessment, direction, level) {
    if (assessment %in% recheck$assessment) return(rep(evidence_points(direction, level), draws))
    u <- runif(draws)
    if (direction == "Too little evidence") {
      supports <- u < missed[2, ]
      mixed <- !supports & u < missed[2, ] + missed[3, ]
      new_level <- levels[sample.int(length(levels), draws, replace = TRUE)]
      return(evidence_points(case_when(supports ~ "Supports", mixed ~ "Mixed", .default = ""), new_level))
    }
    step <- u < wrong[2, ]
    lost <- !step & u < wrong[2, ] + wrong[3, ]
    new_direction <- case_when(lost ~ "", !step ~ direction, direction == "Mixed" ~ "Supports", .default = "Mixed")
    neighbour <- if (level == 2) sample(c(1, 3), draws, replace = TRUE) else rep(2, draws)
    evidence_points(new_direction, if_else(runif(draws) < moved, neighbour, level))
  })
  matrix(unlist(points), nrow = length(points), byrow = TRUE, dimnames = list(assessments$assessment, NULL))
}

# Cluster bootstrap: whole proposals are resampled, because measures in the same proposal are related
bootstrap_index <- function(rated, simulated = NULL, draws = DRAWS, seed = 2026) {
  ids <- unique(rated$id)
  if (length(ids) < 2) return(rep(NA_real_, draws))
  set.seed(seed)
  times <- rmultinom(draws, length(ids), rep(1, length(ids)))[match(rated$id, ids), , drop = FALSE]
  points <- if (is.null(simulated)) rated$points else simulated[rated$assessment, , drop = FALSE]
  100 * colSums(times * points) / colSums(times)
}
interval <- function(x) unname(quantile(x, c(0.025, 0.975), na.rm = TRUE))

summarise_index <- function(rated, simulated) {
  known <- rated |> filter(direction != "Too little evidence")
  sampling <- interval(bootstrap_index(rated))
  total <- bootstrap_index(rated, simulated)
  tibble(index = 100 * mean(rated$points), low = interval(total)[1], high = interval(total)[2],
         middle = median(total), sampling_low = sampling[1], sampling_high = sampling[2],
         measures = nrow(rated), proposals = n_distinct(rated$id),
         supports = sum(rated$direction == "Supports"), mixed = sum(rated$direction == "Mixed"),
         contradicts = sum(rated$direction == "Contradicts"),
         too_little = sum(rated$direction == "Too little evidence"),
         index_known = if (nrow(known)) 100 * mean(known$points) else NA_real_,
         index_equal = 100 * mean(sign(rated$points) * if_else(rated$direction == "Mixed", 0.5, 1)))
}

last_sunday <- function(date) date - as.integer(format(date, "%u")) %% 7

# measures: one row per measure with id, date, sender, committee, parties (list), status,
# assessment, direction, level. recheck: the rows of ratings/recheck.csv
evidence_index <- function(measures, recheck, collected, rated_from) {
  measures <- measures |> mutate(date = as.Date(date)) |> filter(status != "outside")
  rated <- measures |> filter(status == "assessed") |> mutate(points = evidence_points(direction, level))
  assessments <- rated |> distinct(assessment, direction, level)
  simulated <- simulate_points(assessments, recheck)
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
      summarise_index(rows, simulated) |> mutate(week = format(w), .before = 1)
    }) |>
    list_rbind()
  groups <- function(rows, name) {
    rows |> filter(!is.na(.data[[name]])) |> group_by(group = .data[[name]]) |>
      group_modify(\(d, key) if (nrow(d) >= MIN_GROUP) summarise_index(d, simulated) else
        tibble(measures = nrow(d), proposals = n_distinct(d$id))) |>
      ungroup()
  }
  sensitivity <- map(c(0.5, 1, 2), \(scale) {
    draws <- bootstrap_index(current, simulate_points(assessments, recheck, scale = scale))
    tibble(scale, low = interval(draws)[1], middle = median(draws), high = interval(draws)[2])
  }) |> list_rbind()
  list(version = INDEX_VERSION, week = format(week), from = rated_from, trend_weeks = TREND_WEEKS,
       min_group = MIN_GROUP, headline = summarise_index(current, simulated), trend = trend,
       sensitivity = sensitivity, recheck = map(error_counts(recheck), as.list),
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
