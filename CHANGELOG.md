<!-- markdownlint-disable MD022 MD024 MD032 MD030 -->

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [unreleased] - xx.xx.xxxx

## [0.10.0] - 21.12.2026

-   Added discovery of testthat titles built with `paste()` and `paste0()` using string literals and fixed selection of `describe()` groups (#49)
-   Added `RTestAdapter.env` to set environment variables per workspace folder for ordinary test runs, not debug sessions (#49)
-   Changed the adapter to launch `Rscript` without a shell (#48)
-   Fixed reporting of results split across output chunks and grouped test results in testthat 3.3 (#48)
-   Applied MITNC-1.0 only to contributions solely owned by Eren Akbiyik. Prior grants remain intact, other contributors' work remains under MIT, and separately licensed material retains its own terms (#47)
-   Updated `word-wrap`, `yaml` and `lint-staged` without changing runtime dependencies (#46)

## [0.9.1] - 27.10.2025

-   Fixed handling of multiple workspace folders (#39) (Thanks to @kubajal)
-   Enabled the 'refresh tests' button in non-debug builds (#43) (Thanks to @kubajal)
-   Added 3 new options in .vscode/settings.json for specifying R root package path and testthat/tinytest search paths (#38) (Thanks to @kubajal)

## [0.9.0] - 25.07.2025

-   Support tinytest framework (Thanks to @kubajal)

## [0.8.1] - 03.06.2025

-   Allow debugging single tests (Thanks to @kubajal - resolves #31)

## [0.8.0] - 08.03.2025

### Changed

-   Stopped obfuscating stdout of tests (Thanks to @kubajal - resolves #30)

## [0.7.0] - 30.05.2023

### Changed

-   Bump supported VSCode version

## [0.6.3] - 30.05.2023

### Fixed

-   Parsing issue (#26)

## [0.6.2] - 15.01.2023

### Fixed

-   Release pipeline issues

## [0.6.1] - 14.01.2023

### Fixed

-   Some security vulnerabilities

## [0.6.0] - 31.07.2022

### Added

-   Migrated to the native Testing API of VSCode

### Removed

-   VSCode Test Adapter dependency

### Fixed

-   Some security vulnerabilities

## [0.5.4] - 01.03.2022

### Fixed

-   Inverted `devtools` method conditional

## [0.5.3] - 01.03.2022

### Fixed

-   `test_active_files` is not available in `devtools` under version "2.4.0" (#12, #16)

## [0.5.2] - 01.03.2022

### Fixed

-   Testthat calls with namespace not being parsed
-   An edge case with BDD testing

### Added

-   Improved error reporting for failed devtools calls

## [0.5.1] - 21.02.2022

### Fixed

-   R reporter missing from the .vsix package
-   Changelog links

## [0.5.0] - 21.02.2022

### Added

-   Test results are reported as soon as the test is run, instead of waiting for the file to be exhausted.

### Changed

-   Now the adapter has a testthat reporter of its own! Thanks a lot for the contribution @krlmlr
-   Support for the new version of vscode-test-adapter-api
-   Bumped some dependencies including tree-sitter

### Fixed

-   Repeated issues with testthat's new versions (#12)

### Removed

-   Some unnecessary dependencies, reducing package size

## [0.4.1] - 22.07.2021

### Fixed

-   Issues with parsing test outputs for new versions of R / testthat (#12)
-   Ubuntu CI issues with Azure pipelines

## [0.4.0] - 22.03.2021

### Added

-   Support for BDD testing functionality of testthat (i.e. `describe`-`it`)
-   Multiple package support in a workspace

### Changed

-   Remove temporary file path clean-ups as it is not possible to workaround the race condition
-   Test files are run one by one to provide immediate test state results in file level

## [0.3.0] - 20.02.2021

### Changed

-   Use WebAssembly binaries for parsing R code, removing OS-dependency

### Fixed

-   Occasional reloads triggered by temp files

## [0.2.2] - 17.02.2021

### Fixed

-   Wrong test id in single test runs, causing the tests to always show up as passed

## [0.2.1] - 14.02.2021

### Added

-   Ignore test files created by R CMD check

## [0.2.0] - 20.01.2021

### Added

-   Much better Rscript path resolution
-   Rscript path support with `RTestAdapter.RscriptPath` configuration.
-   More tests for adapter run checks

### Changed

-   Cancel processes with "SIGINT" instead of "SIGTERM" on command.

## [0.1.2] - 19.01.2021

### Fixed

-   Binary path resolution for all platforms

## [0.1.1] - 19.01.2021

### Fixed

-   tree-sitter path resolution for Windows
-   Some possible issues with tree-sitter output parser

## [0.1.0] - 18.01.2021

### Added

-   Better testing

### Changed

-   Prevent concurrent parsing and running
-   Allow empty test files
-   Manually generate temporary test file names

### Fixed

-   Race condition on temporary file registration and directory watcher triggers

## [0.0.2] - 2021-01-17

### Fixed

-   Fix Azure Pipelines authentication error.

## [0.0.1] - 2021-01-17

### Added

-   Initial release of the VS Code R Test Explorer extension.
-   Contains the infrastructure to parse and run R tests written with testthat framework.

[unreleased]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.10.0...HEAD
[0.10.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.6.3...v0.7.0
[0.6.3]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.5.4...v0.6.0
[0.5.4]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.0.2...v0.1.0
[0.0.2]: https://github.com/meakbiyik/vscode-r-test-adapter/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/meakbiyik/vscode-r-test-adapter/releases/tag/v0.0.1
