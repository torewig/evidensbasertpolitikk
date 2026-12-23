library(testthat)
suppressPackageStartupMessages({library(dplyr); library(purrr); library(stringr); library(httr2); library(xml2); library(DBI)})
source("../R/functions.R")
xml <- \(body) read_xml(str_c("<Innstilling><ForslagTilVedtak>", body, "</ForslagTilVedtak></Innstilling>"))

test_that("references are parsed with hyphen and en dash", {
  r <- parse_reference(c("Dokument 8:7 S (2025-2026), Innst. 1 S (2025-2026)", "Dokument 8:157 LS (2025\u20132026)", "Meld. St. 1"))
  expect_equal(r$publication_id, c("dok8-202526-007s", "dok8-202526-157ls", NA))
  expect_equal(r$submitted_session, c("2025-2026", "2025-2026", NA))
})
test_that("each request is one measure and numbering is removed", {
  m <- parse_measures(xml("<Liste><Pkt><A>1. Stortinget ber regjeringen a.</A></Pkt><Pkt><A>Stortinget ber regjeringen b.</A></Pkt></Liste>"), FALSE)
  expect_equal(m$measure, c("Stortinget ber regjeringen a.", "Stortinget ber regjeringen b."))
})
test_that("list points keep their lead-in", {
  m <- parse_measures(xml("<A>Stortinget ber regjeringen:</A><Liste><Pkt><A>bygge vei</A></Pkt></Liste>"), FALSE)
  expect_equal(m$measure, "Stortinget ber regjeringen bygge vei")
})
test_that("legal text is one row, separate from requests", {
  m <- parse_measures(xml("<A>I lov X gj\u00f8res f\u00f8lgende endringer:</A><A>\u00a7 1 skal lyde: y</A><Liste><Pkt><A>Loven trer i kraft straks.</A></Pkt></Liste><A>Stortinget ber regjeringen c.</A>"), TRUE)
  expect_equal(m$kind, c("request", "legal_text"))
  expect_match(m$measure[2], "skal lyde.*trer i kraft")
  expect_no_match(m$measure[2], "Stortinget ber")
})
test_that("names are read from titles", {
  expect_equal(names_in_title("Representantforslag fra stortingsrepresentantene A B, C D og E F om x"), c("A B", "C D", "E F"))
  expect_true(is.na(names_in_title("Representantforslag om x")))
})
test_that("proposers omitted by the service are added from the title", {
  person <- \(id, f, l) list(id = id, fornavn = f, etternavn = l, parti = list(id = "V"))
  case <- list(id = 1, dokumentgruppe = 4, tittel = "Representantforslag fra stortingsrepresentantene A B, C D og E F om x",
               forslagstiller_liste = list(person("1", "A", "B"), person("2", "C", "D")))
  people <- parse_people(list(person("3", "E", "F")), "representative")
  p <- parse_proposers(list(case), people)
  expect_equal(p$person_id, c("1", "2", "3"))
  expect_equal(p$source, c("api", "api", "title"))
})
source("../R/bills.R")
test_that("bill references give the same id from the feed and the Storting", {
  r <- parse_bill_reference(c("Prop. 39 L (2026\u20132027) Endringer i jordlova", "Prop. 54 LS (2025-2026), Innst. 386 S (2025-2026)", "Meld. St. 4 (2025\u20132026)"))
  expect_equal(r$publication_id, c("prop-202627-039l", "prop-202526-054ls", NA))
  expect_equal(as.character(r$reference[1]), "Prop. 39 L (2026\u20132027)")
})
test_that("the feed gives title, date and link without tracking", {
  doc <- read_xml('<rss xmlns:a="http://www.w3.org/2005/Atom"><channel><item><title>Prop. 7 L (2025-2026) Endringer i x-loven</title>
    <link>https://example.org/a/?utm=1</link><description>Kort om loven.</description><a:updated>2025-10-17T10:00:00Z</a:updated></item></channel></rss>')
  b <- parse_feed(doc, "D")
  expect_equal(c(b$title, b$submitted, b$link, b$summary, b$ministry), c("Endringer i x-loven", "2025-10-17", "https://example.org/a/", "Kort om loven.", "D"))
})
test_that("budget bills are recognised", {
  is_budget <- \(x) str_detect(x, BUDGET)
  expect_true(all(is_budget(c("Endringar i statsbudsjettet 2026 under Finansdepartementet", "Skatter og avgifter 2027", "Kommuneproposisjonen 2027"))))
  expect_false(any(is_budget(c("Endringer i jordlova", "Lov om inkasso"))))
})
