test_that("reporter emits framed JSON with test outcomes and diagnostics", {
  lines <- capture.output(test_file(
    test_path("reporters/tests.R"), reporter = VSCodeReporter, stop_on_failure = FALSE
  ))
  marker <- "VSCODE_R_TEST:"
  expect_true(all(startsWith(lines, marker)))
  events <- lapply(substring(lines, nchar(marker) + 1), jsonlite::fromJSON)
  types <- vapply(events, `[[`, character(1), "type")
  expect_identical(head(types, 2), c("start_reporter", "start_file"))
  expect_identical(tail(types, 2), c("end_file", "end_reporter"))
  expect_identical(events[[2]]$filename, "tests.R")
  expect_identical(events[[length(events) - 1]]$filename, "tests.R")

  labels <- c("Success", "Failure:1", "Failure:2a", "Error:1", "errors get tracebacks",
              "explicit skips are reported", "empty tests are implicitly skipped",
              "warnings get backtraces")
  lifecycle <- events[3:(length(events) - 2)]
  expect_identical(vapply(lifecycle, `[[`, character(1), "type"), c(
    rep(c("start_test", "add_result", "end_test"), 7),
    "start_test", "add_result", "add_result", "end_test"
  ))
  expect_identical(vapply(lifecycle, `[[`, character(1), "test"),
                   rep(labels, c(rep(3, 7), 4)))
  results <- events[types == "add_result"]
  expect_identical(vapply(results, `[[`, character(1), "result"), c(
    "success", "failure", "failure", "error", "error", "skip", "skip", "warning", "success"
  ))
  # testthat versions differ in traceback locations and diagnostic wording.
  for (result in results) {
    expect_identical(result$filename, "tests.R")
    expect_match(result$location, "^tests[.]R:[0-9]+:[0-9]+$")
    if (result$result != "success") expect_match(result$message, ".+")
  }
  expect_match(results[[4]]$message, "stop")
  expect_match(results[[8]]$message, "def")
})
