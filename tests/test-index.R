# Run from this folder: Rscript test-index.R
suppressPackageStartupMessages({library(testthat); library(dplyr); library(purrr)})
source("../index.R", encoding = "UTF-8")

row <- \(id, date, direction, level = 1, status = "assessed", party = "A", sender = "representatives", assessment = id) {
  tibble(id = id, assessment, date = date, committee = "K", parties = list(party), sender, status, direction, level)
}

test_that("points follow the direction and the best design", {
  expect_equal(evidence_points(c("Supports", "Supports", "Supports", "Mixed", "Mixed"), c(1, 2, 3, 1, 3)),
               c(1, 0.8, 0.6, 0.5, 0.3))
  expect_equal(evidence_points(c("Too little evidence", "Contradicts", "Too little evidence"), c(1, 1, NA)), c(0, 0, 0))
})
checked <- \(old, new, old_level = 1, new_level = 1) tibble(assessment = paste0("c", seq_along(old)),
  old_direction = old, old_level, new_direction = new, new_level)
right <- checked(rep(c("Too little evidence", "Supports"), each = 2000), rep(c("Too little evidence", "Supports"), each = 2000))
wrong <- checked(rep(c("Too little evidence", "Supports"), each = 20), rep(c("Supports", "Supports"), each = 20))
many <- bind_rows(map(1:60, \(i) row(paste0("p", i), "2026-05-05", if (i %% 3) "Too little evidence" else "Supports"))) |>
  mutate(points = evidence_points(direction, level))
simulate <- \(rows, recheck, ...) simulate_points(distinct(rows, assessment, direction, level), recheck, ...)

test_that("the sampling interval contains the index and collapses when all proposals agree", {
  expect_equal(interval(bootstrap_index(filter(many, direction == "Supports"))), c(100, 100))
  range <- interval(bootstrap_index(many))
  expect_true(range[1] < 100 / 3 && range[2] > 100 / 3)
})
test_that("errors are counted by kind", {
  counts <- error_counts(checked(c("Too little evidence", "Too little evidence", "Supports", "Mixed", "Supports", "Supports"),
                                 c("Mixed", "Too little evidence", "Too little evidence", "Supports", "Supports", "Supports"),
                                 c(NA, NA, 2, 2, 2, 2), c(2, NA, NA, 2, 1, 2)))
  expect_equal(unname(counts$missed), c(1, 0, 1, 0))
  expect_equal(unname(counts$wrong), c(2, 1, 1))
  expect_equal(unname(counts$level), c(2, 1))
})
test_that("a clean recheck leaves the interval nearly unchanged and missed research raises it", {
  plain <- interval(bootstrap_index(many))
  expect_equal(interval(bootstrap_index(many, simulate(many, right))), plain, tolerance = 0.03)
  expect_gt(median(bootstrap_index(many, simulate(many, wrong))), plain[2])
  expect_equal(bootstrap_index(many, simulate(many, wrong, scale = 0)), bootstrap_index(many))
})
test_that("rechecked assessments are held fixed and the draws are reproducible", {
  own <- wrong |> mutate(assessment = replace(assessment, 1:2, c("p1", "p3")))
  points <- simulate(many, own)
  expect_true(all(points["p1", ] == 0) && all(points["p3", ] == 1))
  expect_identical(points, simulate(many, own))
})
test_that("measures sharing an assessment are wrong together", {
  shared <- many |> mutate(assessment = direction)
  expect_equal(nrow(simulate(shared, wrong)), 2)
})
test_that("weeks end on the last Sunday", {
  expect_equal(format(last_sunday(as.Date(c("2026-12-20", "2026-12-21", "2026-12-26")))), rep("2026-12-20", 3))
})
test_that("a week with unassessed measures is not counted", {
  rows <- bind_rows(map(1:40, \(i) row(paste0("p", i), "2026-05-05", "Supports")),
                    row("new", "2026-06-10", NA, NA, "waiting"))
  index <- evidence_index(rows, right, "2026-07-01", "2026-01-01")
  expect_equal(index$week, "2026-06-07")
  expect_equal(index$headline$index, 100)
})
test_that("windows with too few measures have no value", {
  index <- evidence_index(row("p1", "2026-05-05", "Supports"), right, "2026-07-01", "2026-01-01")
  expect_false("index" %in% names(index$trend))
})
test_that("the history keeps the first value of each week and version", {
  path <- tempfile(); rows <- bind_rows(map(1:40, \(i) row(paste0("p", i), "2026-05-05", "Supports")))
  index <- evidence_index(rows, right, "2026-06-01", "2026-01-01")
  added <- record_index(index, path, as.Date("2026-06-02")); before <- readLines(path)
  expect_gt(added, 0)
  index$trend$index[!is.na(index$trend$index)] <- 1
  expect_equal(record_index(index, path, as.Date("2026-06-09")), 0)
  expect_equal(readLines(path), before)
})
