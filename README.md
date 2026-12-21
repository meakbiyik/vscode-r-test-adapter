# R Test Adapter for Visual Studio Code

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
[![Build Status](https://dev.azure.com/meakbiyik/vscode-r-test-adapter/_apis/build/status/meakbiyik.vscode-r-test-adapter?branchName=master)](https://dev.azure.com/meakbiyik/vscode-r-test-adapter/_build/latest?definitionId=1&branchName=master)

This extension is built to help you run R tests on VSCode. Currently only `testthat` and `tinytest` frameworks are supported. You can run and debug individual tests.

## Requirements

This extension expects `Rscript` to be in the path, or pointed with the `RTestAdapter.RscriptPath` setting, and requires `devtools>=2.3.2` to be installed for the environment Rscript is connected to.
Additionally, in order to debug tests, you will need to install:
 1. the [R Debugger extension](https://marketplace.visualstudio.com/items/?itemName=RDebugger.r-debugger)
 2. the [vscDebugger](https://github.com/ManuelHentschel/vscDebugger) package in R

## testthat title discovery

The adapter discovers `test_that()`, `describe()` and `it()` titles written as quoted strings or as `paste()` and `paste0()` calls with quoted string arguments. Calls can span multiple lines. For example, `paste("read", "file")` gives `read file`, `paste("read", "file", sep = "-")` gives `read-file`, and `paste0("read", "File")` gives `readFile`.

Discovery does not run R. Titles that depend on variables, nested calls or other expressions are skipped. Only `paste()` supports a literal `sep` argument.

## Configuration

The following parameters are supported .vscode/settings.json.

#### R package root

The following option is used in the `devtools::load_all` call
in the R code entry point. Empty value means the current workspace folder
in VSCode.

```json
{
    "RTestAdapter.RPackageRoot": "" // default
}
```

#### Test environment

Set `RTestAdapter.env` in a workspace folder's `.vscode/settings.json` to add or
replace environment variables for **Run Test** with `testthat` and `tinytest`.
Other variables are inherited from VS Code. Values are literal strings, not
shell expressions. The default is `{}`.

```json
{
    "RTestAdapter.env": {
        "NOT_CRAN": "true",
        "TEST_DATA_DIR": "data/test fixtures"
    }
}
```

This setting does not apply to **Debug Test** (launched by R Debugger) or the
initial `devtools` version check.

#### Test search paths

The following two options define where to look for tests relative to the current workspace folder.
After modifying those entries, please use the 'Rediscover tests' button in the top of the Testing Tab.
```json
{
    "RTestAdapter.testthatSearchPath": "**/tests/testthat/**/test*.R",  // default
    "RTestAdapter.tinytestSearchPath": "**/inst/tinytest/**/test*.R"    // default
}
```
