import { expect } from "chai";
import { promises as fs } from "fs";
import * as path from "path";
import * as tmp from "tmp-promise";
import { v4 as uuid } from "uuid";
import * as vscode from "vscode";
import { loadTestsFromFile } from "../../src/loader";
import { getTestingTools } from "../../src/main";
import { runHandler } from "../../src/runner";
import { encodeNodeId, getOrCreateFile, ItemFramework } from "../../src/util";
import { recordTestRun } from "./recordTestRun";

async function expectRunPassed(...items: vscode.TestItem[]) {
    const tools = getTestingTools();
    const request = new vscode.TestRunRequest(items);
    const { recording, outcomes } = recordTestRun(tools.controller.createTestRun(request));
    const controller = { ...tools.controller, createTestRun: () => recording };
    await runHandler({ ...tools, controller }, request, recording.token);
    expect(outcomes).to.have.members(items.map((item) => `passed ${item.id}`));
}

suite("RTestAdapter.env", () => {
    test("Run Test applies folder overrides to testthat and tinytest only for configured runs", async () => {
        await vscode.extensions.getExtension("meakbiyik.vscode-r-test-adapter")!.activate();
        const tools = getTestingTools();
        const folder = vscode.workspace.workspaceFolders![0];
        const config = vscode.workspace.getConfiguration("RTestAdapter", folder.uri);
        // VS Code stores folder settings at workspace scope in a single-folder window.
        const multiRoot = !!vscode.workspace.workspaceFile;
        const target = multiRoot
            ? vscode.ConfigurationTarget.WorkspaceFolder
            : vscode.ConfigurationTarget.Workspace;
        const settings = config.inspect("env")!;
        const previous = multiRoot ? settings.workspaceFolderValue : settings.workspaceValue;
        const inherited = {
            R_ADAPTER_TEST_KEEP: process.env.R_ADAPTER_TEST_KEEP,
            R_ADAPTER_TEST_CHANGE: process.env.R_ADAPTER_TEST_CHANGE,
        };
        const literal = `space $HOME %PATH% '" & ; C:\\tmp`;
        // devtools 2.3.2 filters tests/testthat by basename, ignoring the supplied directory.
        const testthat = vscode.Uri.joinPath(folder.uri, "tests", "testthat", `test-env-${uuid()}.R`);
        // Ignore even delayed watcher events, as the runner does for its temporary loaders.
        tools.tempFilePaths.push(testthat.fsPath);
        let fixture: tmp.FileResult | undefined;
        const dir = await tmp.dir({ tmpdir: folder.uri.fsPath, unsafeCleanup: true });
        const checks = (output: string) => `expect_equal(Sys.getenv("R_ADAPTER_TEST_KEEP"), "inherited")
            expect_equal(Sys.getenv("R_ADAPTER_TEST_CHANGE"), ${JSON.stringify(literal)})
            writeLines(Sys.getenv("R_ADAPTER_TEST_CHANGE"), ${JSON.stringify(output)}, sep = "")`;
        const testthatOutput = path.join(dir.path, "testthat-value");
        const tinytestOutput = path.join(dir.path, "tinytest-value");
        const tinytest = vscode.Uri.file(path.join(dir.path, "tiny-env.R"));
        const marker = path.join(dir.path, "sibling-ran");
        try {
            process.env.R_ADAPTER_TEST_KEEP = "inherited";
            process.env.R_ADAPTER_TEST_CHANGE = "original";
            fixture = await tmp.file({
                tmpdir: path.dirname(testthat.fsPath),
                name: path.basename(testthat.fsPath),
                discardDescriptor: true,
            });
            await fs.writeFile(
                testthat.fsPath,
                String.raw`test_that(paste("it's", "\"quoted\"", "C:\\tmp"), {
                    ${checks(testthatOutput)}
                })
                test_that("unselected sibling", {
                    writeLines("ran", ${JSON.stringify(marker)})
                    expect_true(TRUE)
                })` + "\n"
            );
            await fs.writeFile(tinytest.fsPath, checks(tinytestOutput) + "\n");
            const file = getOrCreateFile(ItemFramework.Testthat, tools, testthat, true);
            await loadTestsFromFile(tools, file);
            const selected = file.children.get(
                encodeNodeId(testthat.fsPath, `it's "quoted" C:\\tmp`)
            );
            expect(selected).not.to.be.undefined;
            const tiny = getOrCreateFile(ItemFramework.Tinytest, tools, tinytest, false);
            try {
                await config.update("env", { R_ADAPTER_TEST_CHANGE: literal }, target);
                await expectRunPassed(selected!, tiny);
                for (const output of [testthatOutput, tinytestOutput]) {
                    expect(await fs.readFile(output, "utf8")).to.equal(literal);
                }
                expect(await fs.readdir(dir.path)).not.to.include(path.basename(marker));
                expect(process.env.R_ADAPTER_TEST_CHANGE).to.equal("original");
            } finally {
                await config.update("env", previous, target);
            }

            await fs.writeFile(
                tinytest.fsPath,
                'expect_equal(Sys.getenv("R_ADAPTER_TEST_CHANGE"), "original")\n'
            );
            await expectRunPassed(tiny);
        } finally {
            for (const [name, value] of Object.entries(inherited)) {
                if (value === undefined) {
                    delete process.env[name];
                } else {
                    process.env[name] = value;
                }
            }
            tools.controller.items.delete(testthat.path);
            tools.controller.items.delete(tinytest.path);
            await Promise.all([fixture?.cleanup(), dir.cleanup()]);
        }
    });
});
