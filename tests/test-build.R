# Run from this folder after a build: Rscript test-build.R
# TERM_ID=2021-2025 checks that term instead of the current one
library(testthat); library(jsonlite)
site <- Sys.getenv("SITE_DIR", "../site")
term <- Sys.getenv("TERM_ID"); earlier <- nzchar(term)
read <- \(name) read_json(file.path(site, "data", term, name))
con <- DBI::dbConnect(RSQLite::SQLite(), file.path(Sys.getenv("STORTING_DATA", if (earlier) paste0("../collector/data-", term) else "../collector/data"), "storting.sqlite"))
count <- \(sql) DBI::dbGetQuery(con, sql)[[1]]
proposals <- read("proposals.json"); people <- read("people.json")
representatives <- Filter(\(p) p$sender == "representatives", proposals)

test_that("every proposal and measure reaches the site once", {
  expect_length(representatives, count("SELECT COUNT(DISTINCT publication_id) FROM proposals"))
  expect_equal(sum(lengths(lapply(representatives, `[[`, "measures"))), count("SELECT COUNT(*) FROM measures"))
})
test_that("every government bill outside the budget reaches the site with a ministry and measures", {
  bills <- Filter(\(p) p$sender == "government", proposals)
  expect_setequal(vapply(bills, `[[`, "", "id"), DBI::dbGetQuery(con, "SELECT publication_id FROM bills WHERE is_budget = 0")[[1]])
  slugs <- vapply(people, `[[`, "", "slug")
  for (p in bills) {
    # The Storting's data only lists current ministers, and lacks the ministry for a few older bills
    if (earlier) expect_length(p$ministers, 0)
    else expect_true(nzchar(p$ministry) && length(p$ministers) > 0 && all(unlist(p$ministers) %in% slugs), info = p$id)
    expect_true(length(p$measures) %in% 1:5, info = p$id)
  }
})
test_that("proposals per person match the database", {
  db <- DBI::dbGetQuery(con, "SELECT p.person_id, COUNT(DISTINCT o.publication_id) n FROM proposers p
    JOIN proposals o USING (proposal_id) JOIN people q USING (person_id) GROUP BY 1")
  slugs <- unlist(lapply(proposals, \(p) lapply(p$proposers, `[[`, "slug")))
  expect_equal(sort(as.integer(table(slugs))), sort(db$n))
  expect_true(all(slugs %in% vapply(people, `[[`, "", "slug")))
})
test_that("dates fall within the session", {
  ok <- vapply(proposals, \(p) p$date >= paste0(substr(p$session, 1, 4), "-09-01") &&
                 p$date <= paste0(substr(p$session, 6, 9), "-09-30"), NA)
  expect_true(all(ok))
})
test_that("only proposals inside the rating period carry ratings", {
  meta <- read("meta.json")
  for (p in proposals) for (m in p$measures) expect_equal(m$status == "outside", p$date < meta$rated_from)
  if (earlier) expect_true(all(vapply(proposals, \(p) p$date <= meta$rated_to, NA)))
})
test_that("every assessed measure has an assessment, and every cited study is listed", {
  assessments <- read("assessments.json"); ids <- vapply(assessments, `[[`, "", "id")
  used <- unlist(lapply(proposals, \(p) lapply(p$measures, \(m) if (m$status == "assessed") m$assessment)))
  expect_true(all(used %in% ids))
  dois <- unlist(lapply(assessments, `[[`, "dois"))
  expect_true(all(dois %in% vapply(read("sources.json"), `[[`, "", "doi")))
})
test_that("a direction rests on at least one study with a comparison", {
  sources <- read("sources.json")
  level <- setNames(vapply(sources, `[[`, 1L, "level"), vapply(sources, `[[`, "", "doi"))
  for (a in read("assessments.json")) if (a$direction != "Too little evidence") {
    expect_true(any(level[unlist(a$dois)] %in% 1:3), info = a$id)
  }
})
test_that("every cited study has a full reference and one field", {
  for (s in read("sources.json")) for (k in c("authors_full", "year", "title", "journal", "field", "verified_in")) {
    expect_true(is.character(s[[k]]) && nzchar(s[[k]]), info = paste(s$doi, k))
  }
})
DBI::dbDisconnect(con)
test_that("every thorough search in the log is shown on its assessment", {
  logged <- read.csv(file.path(Sys.getenv("RATINGS_DIR", "../ratings"), term, "thorough-searches.csv"), fileEncoding = "UTF-8-BOM")
  shown <- Filter(\(a) !is.null(a$searches), read("assessments.json"))
  expect_setequal(vapply(shown, `[[`, "", "id"), logged$assessment)
  expect_true(all(logged$searches >= 3))
})
