# Lists measures that wait for assessment, with politicians and parties masked.
# Usage: Rscript tools/waiting.R [output.md]   (run build.R first)
suppressPackageStartupMessages({library(purrr); library(stringr); library(jsonlite)})
invisible(Sys.setlocale("LC_CTYPE", "C.UTF-8"))
here <- dirname(sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE)))
data <- file.path(Sys.getenv("SITE_DIR", file.path(here, "..", "site")), "data")
out <- c(commandArgs(TRUE), "waiting.md")[1]

proposals <- read_json(file.path(data, "proposals.json"))
people <- read_json(file.path(data, "people.json"))
reasoning <- read_json(file.path(data, "reasoning.json"))
reasoning <- set_names(map_chr(reasoning, \(r) r$text %||% ""), map_chr(reasoning, "id"))

names <- c(map_chr(people, \(p) str_c(p$first, " ", p$last)), map_chr(people, "last"),
           unlist(map(proposals, \(p) map_chr(p$proposers, "name")))) |> unique()
names <- names[str_length(names) > 4]
names <- names[order(-str_length(names))]
parties <- c("Fremskrittspartiets?", "Framstegspartiet", "H\u00f8yres?", "Arbeiderpartiets?", "Arbeidarpartiet", "Senterpartiets?",
             "Sosialistisk Venstrepartis?", "SVs?", "R\u00f8dts?", "Raudt", "Milj\u00f8partiet De Gr\u00f8nnes?", "MDGs?",
             "Kristelig Folkepartis?", "Kristeleg Folkeparti", "KrFs?", "Venstres?", "FrPs?")
mask <- function(text) {
  text |>
    str_replace_all(str_c("\\b(", str_c(parties, collapse = "|"), ")\\b"), "[parti]") |>
    str_replace_all(str_c("\\b(", str_c(str_escape(names), collapse = "|"), ")\\b"), "[navn]")
}

waiting <- keep(proposals, \(p) some(p$measures, \(m) m$status == "waiting"))
blocks <- map_chr(waiting, \(p) {
  rows <- keep(p$measures, \(m) m$status == "waiting")
  str_c("## ", p$id, "\n\n", mask(p$title), "\n\n",
        str_c(map_chr(rows, \(m) str_c(m$no, ". ", mask(m$text))), collapse = "\n"),
        "\n\n### Begrunnelse\n\n", mask(reasoning[[p$id]]), "\n")
})
writeLines(blocks, out, useBytes = TRUE)
message(length(waiting), " proposals with ", sum(map_int(waiting, \(p) sum(map_chr(p$measures, "status") == "waiting"))),
        " waiting measures written to ", out)
