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
