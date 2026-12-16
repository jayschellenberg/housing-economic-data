# =============================================================================
# r/12c_census_prev_adjusted.R
# Adds Statistics Canada's restated previous-census population to
# census_profile.json: each census reports the previous census's population on
# the CURRENT boundaries (2021 census: "Population, 2016"). r/12's trends carry
# each census's own count on its own boundaries, so an area whose boundary moved
# shows a false jump: Victoria (RM) 1,514 (2016 boundary) -> 1,188 reads -21.5%,
# while StatCan's restated 2016 count is 1,132 (+4.9%). Hanover/Steinbach,
# Stanley/Winkler and both Dauphins moved too (40 Manitoba CSDs, 2016-2021).
#
# Writes trends[<year>].population_prev_adj (the previous census's population
# on <year>'s boundaries) for every Statistics Canada region already in the file
# (PR, CMA, CD, CSD); the narrative (web/src/census-narrative.js) measures change
# against it and chain-links the long-run change. Winnipeg virtual geographies
# are left alone. Run after r/12 (which rebuilds the file from scratch):
#   R_ENVIRON_USER=~/Documents/.Renviron Rscript r/12c_census_prev_adjusted.R
# Costs a handful of CensusMapper calls (one per census x level), cached.
# =============================================================================
suppressPackageStartupMessages({ library(cancensus); library(jsonlite) })
`%||%` <- function(a, b) if (is.null(a)) b else a
.this_dir <- {
  args <- commandArgs(trailingOnly = FALSE)
  m <- sub("^--file=", "", grep("^--file=", args, value = TRUE))
  if (length(m)) dirname(normalizePath(m[1], winslash = "/")) else "r"
}
.key <- getOption("cancensus.api_key", Sys.getenv("CM_API_KEY", Sys.getenv("CANCENSUS_API_KEY", "")))
if (!nzchar(.key)) stop("No CensusMapper API key (CM_API_KEY).", call. = FALSE)
options(cancensus.api_key = .key)
.cache <- Sys.getenv("CM_CACHE_PATH", path.expand("~/cancensus_cache"))
dir.create(.cache, recursive = TRUE, showWarnings = FALSE)
options(cancensus.cache_path = .cache)

FILE <- normalizePath(file.path(.this_dir, "..", "web", "public", "data", "housing", "census_profile.json"),
                      winslash = "/", mustWork = TRUE)
# The census year -> its dataset and the label of the previous census's population.
PREV <- list(
  `2021` = list(ds = "CA21", label = "^Population, 2016$"),
  `2016` = list(ds = "CA16", label = "^Population, 2011$")
)
# CA11 on CensusMapper carries no restated 2006 count, so 2006-2011 stays on each
# census's own boundaries.
LEVELS <- c("PR", "CMA", "CD", "CSD")

j <- fromJSON(FILE, simplifyVector = FALSE)
regs <- j$regions
std <- vapply(regs, function(r) r$level %in% LEVELS, logical(1))
message(sprintf("[12c] %d Statistics Canada regions in census_profile.json", sum(std)))

added <- 0L
for (y in names(PREV)) {
  p <- PREV[[y]]
  v <- list_census_vectors(p$ds, use_cache = TRUE, quiet = TRUE)
  vid <- v$vector[grepl(p$label, v$label)]
  if (length(vid) != 1) stop(sprintf("[12c] %s: %d vectors match %s", p$ds, length(vid), p$label))
  for (lv in LEVELS) {
    want <- which(vapply(regs, function(r) identical(r$level, lv) && !is.null(r$trends[[y]]), logical(1)))
    if (!length(want)) next
    prs <- unique(substr(vapply(regs[want], `[[`, "", "uid"), 1, 2))
    d <- get_census(p$ds, regions = list(PR = prs), level = lv, vectors = c(prev = vid), quiet = TRUE)
    val <- setNames(d$prev, d$GeoUID)
    hit <- 0L
    for (i in want) {
      x <- val[[regs[[i]]$uid]] %||% NA
      if (!is.na(x)) { regs[[i]]$trends[[y]]$population_prev_adj <- round(x); hit <- hit + 1L }
    }
    message(sprintf("[12c] %s %s: %d of %d regions", y, lv, hit, length(want)))
    added <- added + hit
  }
}
j$regions <- regs
j$prevAdjusted <- "trends[year].population_prev_adj = the previous census's population on that year's boundaries (Statistics Canada), r/12c"
writeLines(toJSON(j, auto_unbox = TRUE, null = "null", na = "null", digits = 10), FILE, useBytes = TRUE)
message(sprintf("[12c] wrote %d restated counts to %s", added, FILE))
