# Manitoba Education's "Schools in Manitoba" directory (web.gov.mb.ca/school):
# every school by division with its mailing town and grade range. Used by r/33
# for the service-tier rubric's "school to Grade 12" test — OpenStreetMap
# schools carry no grade levels. Cached as <cache_dir>/mb_schools.csv; delete
# to refresh.
#
# The directory's own "offering Grade 12" search misses K-12 schools (Morris,
# Russell, Souris …), so this walks the division lists instead. Kept: public
# school divisions and First Nations schools. Left out: independent, non-funded
# and faith-board schools (a small private K-12 would make Mitchell a "Grade 12"
# community), adult / evening / virtual / home / institutional listings, and
# Hutterite colony schools — those use a nearby town's mailing address (Dominion City)
# and would credit that town with a high school it doesn't have. Most colony
# schools are NOT named "colony" (Meadow Lane School, mailing town Rosser), so a
# school also counts as a colony school when its address says "Colony", when its
# name is a colony's on the Manitoba Historical Society list
# (mb_hutterite_colonies.txt), starts at K and is not named after its own
# mailing town (Springfield Collegiate, grades 9-12, and Miami School stay), or
# when it shares its town and post-office box with one of those, or when it is
# on SCHOOL_COLONY_IDS below.

SCHOOL_DIR_URL <- "https://web.gov.mb.ca/school/school?action=district"
SCHOOL_SKIP_DIVISIONS <- c("0169", "0163", "0177", "0176", "0125", "0104", "0115",  # adult, virtual, home, institutional …
                           "0107", "0197", "0198", "0165")                         # independent, non-funded, faith boards
SCHOOL_SKIP_NAME <- "colony|adult|alternative|literacy|learning cent|virtual|distance|correspondence|option program|teacher mediated"
# Colony schools the rules above miss, checked by hand. #1610 Kelsey School:
# K-12 at a rural road address under a Rosser mailing address, beside Meadow Lane
# colony's school; Rosser's own school (#1346) teaches K-4.
SCHOOL_COLONY_IDS <- c("1610")

# The colony list sits beside this file; callers define repo_root (r/33 does).
mb_colony_names <- function(dir = file.path(get0("repo_root", ifnotfound = "."), "r", "lib")) {
  f <- file.path(dir, "mb_hutterite_colonies.txt")
  x <- trimws(readLines(f, encoding = "UTF-8", warn = FALSE))
  x[nzchar(x) & !startsWith(x, "#")]
}

# TRUE for colony schools (see the header). `d` needs name, id, town, low, address.
mb_is_colony_school <- function(d, colonies = mb_colony_names()) {
  f <- function(s) tolower(gsub("[^A-Za-z]", "", iconv(s, "UTF-8", "ASCII//TRANSLIT")))
  base <- f(sub("\\s+(School|Collegiate|Elementary)$", "", d$name, ignore.case = TRUE))
  k <- d$low %in% "K"
  col <- grepl("colony", d$address, ignore.case = TRUE) |
    (base %in% f(colonies) & base != f(d$town) & k) |
    d$id %in% SCHOOL_COLONY_IDS
  # Colony schools near one town often share a post-office box (Austin: Box 179
  # for Forest Home, Hidden Valley, Muller and West Plains schools).
  box <- ifelse(grepl("Box\\s*\\d+", d$address, ignore.case = TRUE), paste(f(d$town), gsub("\\s", "", toupper(sub("^.*?(Box\\s*\\d+).*$", "\\1", d$address, ignore.case = TRUE)))), NA)
  col | (k & !is.na(box) & box %in% box[col])
}

mb_school_directory <- function(cache_dir, user_agent = "housing-economic-data") {
  f <- file.path(cache_dir, "mb_schools.csv")
  if (file.exists(f)) {
    d <- read.csv(f, stringsAsFactors = FALSE, encoding = "UTF-8", colClasses = c(id = "character"))
    # Caches written before the address column existed are re-read.
    if ("address" %in% names(d)) return(mb_school_keep(d))
  }
  get <- function(body, query = "") {
    tmp <- tempfile(fileext = ".html")
    h <- curl::new_handle(useragent = user_agent, postfields = body)
    curl::curl_download(paste0(SCHOOL_DIR_URL, query), tmp, handle = h)
    paste(readLines(tmp, encoding = "latin1", warn = FALSE), collapse = "\n")
  }
  top <- paste(readLines(url("https://web.gov.mb.ca/school/school?action=top_page"), warn = FALSE), collapse = " ")
  sel <- regmatches(top, regexpr('<select name="DivisionSelection".*?</select>', top))
  codes <- regmatches(sel, gregexpr('(?<=<option value=")\\d+', sel, perl = TRUE))[[1]]
  codes <- setdiff(codes, SCHOOL_SKIP_DIVISIONS)
  rows <- list()
  for (code in codes) {
    s <- get(paste0("DivisionSelection=", code, "&SchoolsInDistrict=Submit"))
    n <- suppressWarnings(as.integer(sub(".*<strong>\\d+ - \\d+ of (\\d+)</strong>.*", "\\1", s)))
    # One request for the whole list (the paging links take any High/Low).
    if (!is.na(n) && n > 10) s <- get("", sprintf("&High=%d&Low=1&DivisionSelection=%s", n, code))
    m <- regmatches(s, gregexpr('<div class="sc_name">(.*?)</div><div>(.*?)</div></div>', s))[[1]]
    for (b in m) {
      name <- sub('^<div class="sc_name">(.*?)</div>.*$', "\\1", b)
      g <- regmatches(b, regexpr("Grades:</strong>\\s*[^<]*", b))
      if (!length(g)) next                     # the division office itself
      town <- regmatches(b, regexpr("[^>]*(?=, Manitoba<br)", b, perl = TRUE))
      addr <- sub('^.*?</div><div>([^<]*)<br.*$', "\\1", b, perl = TRUE)
      gr <- trimws(sub("Grades:</strong>", "", g))
      rows[[length(rows) + 1]] <- data.frame(
        name = trimws(sub("\\s*#\\d+$", "", name)), id = sub(".*#(\\d+)$", "\\1", name),
        town = if (length(town)) trimws(town) else NA_character_,
        address = if (identical(addr, b)) NA_character_ else trimws(addr),
        low = sub("\\s*to.*$", "", gr), high = suppressWarnings(as.integer(sub("^.*to\\s*", "", gr))),
        division = code, stringsAsFactors = FALSE)
    }
    Sys.sleep(0.5)
  }
  d <- do.call(rbind, rows)
  d <- d[!duplicated(d$id), ]
  write.csv(d, f, row.names = FALSE, fileEncoding = "UTF-8")
  mb_school_keep(d)
}

# The cache keeps every listing; the name and colony rules apply on each read.
mb_school_keep <- function(d) d[!grepl(SCHOOL_SKIP_NAME, d$name, ignore.case = TRUE) & !mb_is_colony_school(d), ]
