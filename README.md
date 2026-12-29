# Evidensbasert politikk

Et statisk nettsted bygget i R fra Stortingets åpne data og regjeringens oversikt over proposisjoner. Nettstedet trenger verken serverkode eller database.

## Kjøre

    ./update.sh              # henter nye forslag og bygger site/ på nytt
    Rscript build.R          # bygger bare dagens stortingsperiode på nytt
    TERM_ID=2021-2025 Rscript build.R   # bygger forrige periode

Krever R 4.3 eller nyere med dplyr, tidyr, purrr, stringr, httr2, xml2, DBI, RSQLite og jsonlite.
Pek en webserver mot `site/`. For å prøve lokalt:

    Rscript -e 'servr::httd("site")'

`index.html` virker ikke hvis den åpnes direkte, fordi nettlesere blokkerer datafilene.

## Daglig oppdatering på GitHub

`.github/workflows/update.yml` henter nye forslag hver morgen, bygger og tester nettstedet og legger det ut med GitHub Pages.
Det skjer også når `main` endres, men da uten ny henting. Databasen lagres i repoet når det har kommet nye forslag.
Pages må være slått på under Settings, Pages, med «GitHub Actions» som kilde.

## Daglig oppdatering på egen server

    15 6 * * * /sti/til/tracker/update.sh

`update.sh` henter nye forslag, men vurderer dem ikke. De vises som «Venter på vurdering» til noen legger inn vurderinger.
Skriptet gir feilkode hvis en tekst ikke kunne hentes eller byggingen feilet.

## Mapper

| Sti | Innhold |
| --- | --- |
| `collector/` | henter forslag fra Stortinget og regjeringen til en SQLite-database |
| `build.R` | gjør database og vurderinger om til `site/data/*.json` |
| `index.R` | regner ut evidensindeksen, brukes av `build.R` |
| `tools/` | lister tiltak som venter, uten navn og partier, og slår opp referanser |
| `web/` | side, stil og skript, kopieres til `site/` |
| `ratings/ai-ratings.csv` | ett svar per tiltak: vurdert eller ikke, mål, vurdering, overførbarhet |
| `ratings/government-measures.csv` | tiltakene i regjeringens forslag, skrevet av Claude Opus 5.6 ut fra sammendragene |
| `ratings/ai-assessments.csv` | retning, styrke, begrunnelse og kilder for hver vurdering |
| `ratings/sources.csv` | kildene med full referanse, fagfelt (`field`), hvor de er kontrollert (`verified_in`) og nivå i evidenshierarkiet (1 randomisert, 2 kvasieksperiment, 3 observasjon, 4 beskrivende, 0 uklart) |
| `ratings/index-history.csv` | indeksen slik den først ble regnet ut for hver uke og metodeversjon. `afterwards` er `TRUE` for uker som ble regnet ut i ettertid |
| `ratings/thorough-searches.csv` | vurderinger som har fått et grundig søk, med antall søk, dato, svaret før søket (`old_direction`) og svaret fra det nye søket alene (`blind_direction`) |
| `ratings/recheck.csv` | vurderinger som er gjort på nytt uten å se det første svaret. `index.R` regner ut feilratene fra denne filen |
| `ratings/recheck-first-round.csv` | den første kontrollen, før de grundige søkene. Brukes ikke lenger |
| `site/` | det ferdige nettstedet, lages av `build.R` |

`STORTING_DATA`, `SITE_DIR`, `RATINGS_DIR` og `RATED_FROM` overstyrer standardvalgene.

## Vurderingene

- Claude Opus 5.6, en KI-modell, har vurdert alle 1634 tiltak siden oktober 2025, 1494 fra representantforslag og 140 fra regjeringens forslag, ut fra sammendrag av studier.
- Flere tiltak kan dele én vurdering. Endres en rad i `ai-assessments.csv`, endres alle tiltak som bruker den.
- En vurdering med retning må ha minst én kilde på nivå 1 til 3. `build.R` stopper hvis den mangler. `direction_before` viser svaret før evidenshierarkiet ble tatt i bruk 23.12.2026.
- Alle 444 referanser ble kontrollert 23.12.2026, 442 mot Crossref eller OpenAlex og en rapport og et arbeidsnotat hos oppdragsgiveren og utgiveren. `check` viser hvilke som ble rettet, `correction` peker til publiserte rettelser, og `check_note` i `ai-assessments.csv` viser hvilke vurderinger som ble endret.
- Prosent vises fra 10 vurderbare tiltak (`MIN_RATED` i `web/app.js`).

## Stortingsperioden 2021–2025

- Data ligger i `collector/data-2021-2025/` og `ratings/2021-2025/`, med samme kolonner som for dagens periode, og bygges til `site/data/2021-2025/`. Perioden er avsluttet og hentes ikke på nytt.
- 1481 forslag med 4593 tiltak, 2209 av dem kan vurderes. Perioden har egen indeks og egne feilrater, og blandes ikke med dagens.
- `field`, `strength` og `transferability` er satt med faste regler for nye vurderinger. `old_direction` i `thorough-searches.csv` er tom når det første svaret selv bygger på et grundig søk.
- Valgte representanter og vararepresentanter som la fram forslag, har egne sider. Statsråder har det ikke, fordi Stortingets data bare oppgir dagens. Fire proposisjoner (Prop. 3 til 6 L, 2021–2022) kom fra regjeringen Solberg.
- Adressene har `2021-2025/` foran sidenavnet, for eksempel `#2021-2025/index`. Periodene står i `TERMS` i `web/app.js` og `earlier_terms` i `build.R`.
- En vurdering som brukes i begge perioder, må rettes i begge mappene.

## Tilbakemeldinger

Siden Tilbakemelding lenker til et privat skjema. Adressen står i `FEEDBACK_FORM` øverst i `web/app.js`. Er den tom, sier siden at skjemaet åpner snart.
Skjemaet må ha et tekstspørsmål med kodeboknavnet `tiltak`, så fyller lenken under hver vurdering det ut.
Svar og eksportfiler skal aldri ligge i dette repoet eller på nettstedet.

## Evidensindeksen

- Formelen står i `index.R` og er forklart på Metode-siden. Øk `INDEX_VERSION` hvis den endres.
- Intervallet (`low`, `high`) kombinerer klynge-bootstrapping av hele forslag med simulerte feil i vurderingene. `sampling_low` og `sampling_high` i `site/data/index.json` er klynge-bootstrapping alene. I `index-history.csv` gjelder `low` og `high` bare klynge-bootstrapping til og med versjon 2.
- Feilratene kommer fra `ratings/recheck.csv`. Nye stikkprøver legges inn der, med `checked_by`. Oppdater også svaret i `ai-assessments.csv`, for kontrollerte vurderinger holdes fast i simuleringen.
- En uke regnes først med når alle tiltak som var sendt inn til da, er vurdert. Uvurderte forslag stopper derfor indeksen.
- `RECORD_INDEX=1 Rscript build.R` lagrer nye uker i historikken. Det gjøres bare etter den ukentlige vurderingen, som er beskrevet i `VURDERING.md`.

## Kjente begrensninger

- Statsbudsjettet, endringer i det, stortingsmeldinger, stemmegivning, partiprogram og nyheter mangler.
- Regjeringens forslag deles i tiltak ut fra sammendrag, ikke hele proposisjonen. Avsenderen kan ikke skjules under vurderingen.
- Forslag som mangler i regjeringens oversikt, legges inn for hånd i `collector/bills-extra.csv`.
- I dagens periode har bare sittende representanter og statsråder egne sider. Varamedlemmer står med navn på forslagene.
- Dokument 8:214 S er datert 2025 i kilden. `build.R` retter årstallet, og siden sier fra om det.

Skrift: Source Serif 4, SIL Open Font License (`web/fonts/OFL.txt`).
