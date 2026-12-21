# R Test Adapter for Visual Studio Code

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
[![Build Status](https://dev.azure.com/meakbiyik/vscode-r-test-adapter/_apis/build/status/meakbiyik.vscode-r-test-adapter?branchName=master)](https://dev.azure.com/meakbiyik/vscode-r-test-adapter/_build/latest?definitionId=1&branchName=master)

[MITNC-1.0](LICENSE) applies only to contributions solely owned by Eren Akbiyik. Contributions by kubajal and other contributors remain under the original MIT license. Separately licensed material remains under its own terms. Earlier grants are unaffected.

This extension is built to help you run R tests on VSCode. Currently only `testthat` and `tinytest` frameworks are supported. You can run and debug individual tests.

## Requirements

This extension expects `Rscript` to be in the path, or pointed with the `RTestAdapter.RscriptPath` setting, and requires `devtools>=2.3.2` to be installed for the environment Rscript is connected to.
Additionally, in order to debug tests, you will need to install:
 1. the [R Debugger extension](https://marketplace.visualstudio.com/items/?itemName=RDebugger.r-debugger)
 2. the [vscDebugger](https://github.com/ManuelHentschel/vscDebugger) package in R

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

#### Test search paths

The following two options define where to look for tests relative to the current workspace folder.
After modifying those entries, please use the 'Rediscover tests' button in the top of the Testing Tab.
```json
{
    "RTestAdapter.testthatSearchPath": "**/tests/testthat/**/test*.R",  // default
    "RTestAdapter.tinytestSearchPath": "**/inst/tinytest/**/test*.R"    // default
}
```
