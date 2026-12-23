# Run from this folder: Rscript test-index.R
suppressPackageStartupMessages({library(testthat); library(dplyr); library(purrr)})
source("../index.R", encoding = "UTF-8")

row <- \(id, date, direction, level = 1, status = "assessed", party = "A", sender = "representatives") {
  tibble(id = id, date = date, committee = "K", parties = list(party), sender, status, direction, level)
}

test_that("points follow the direction and the best design", {
  expect_equal(evidence_points(c("Supports", "Supports", "Supports", "Mixed", "Mixed"), c(1, 2, 3, 1, 3)),
               c(1, 0.8, 0.6, 0.5, 0.3))
  expect_equal(evidence_points(c("Too little evidence", "Contradicts", "Too little evidence"), c(1, 1, NA)), c(0, 0, 0))
})
test_that("the interval contains the index and collapses when all proposals agree", {
  expect_equal(index_interval(c(1, 2), c(1, 2)), c(100, 100))
  points <- rep(c(0, 1), 20); interval <- index_interval(points, rep(1, 40))
  expect_true(interval[1] < 50 && interval[2] > 50)
})
test_that("weeks end on the last Sunday", {
  expect_equal(format(last_sunday(as.Date(c("2026-12-20", "2026-12-21", "2026-12-26")))), rep("2026-12-20", 3))
})
test_that("a week with unassessed measures is not counted", {
  rows <- bind_rows(map(1:40, \(i) row(paste0("p", i), "2026-05-05", "Supports")),
                    row("new", "2026-06-10", NA, NA, "waiting"))
  index <- evidence_index(rows, "2026-07-01", "2026-01-01")
  expect_equal(index$week, "2026-06-07")
  expect_equal(index$headline$index, 100)
})
test_that("windows with too few measures have no value", {
  index <- evidence_index(row("p1", "2026-05-05", "Supports"), "2026-07-01", "2026-01-01")
  expect_false("index" %in% names(index$trend))
})
test_that("the history keeps the first value of each week and version", {
  path <- tempfile(); rows <- bind_rows(map(1:40, \(i) row(paste0("p", i), "2026-05-05", "Supports")))
  index <- evidence_index(rows, "2026-06-01", "2026-01-01")
  added <- record_index(index, path, as.Date("2026-06-02")); before <- readLines(path)
  expect_gt(added, 0)
  index$trend$index[!is.na(index$trend$index)] <- 1
  expect_equal(record_index(index, path, as.Date("2026-06-09")), 0)
  expect_equal(readLines(path), before)
})
