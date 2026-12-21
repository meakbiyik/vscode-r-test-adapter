import parseTestsFromFile from "../../../src/testthat/parser";
import * as parser from "../../../src/testthat/parser";
import { expect } from "chai";
import * as chai from "chai";
import * as deepEqualInAnyOrder from "deep-equal-in-any-order";
import * as chaiAsPromised from "chai-as-promised";
import * as utils from "../../../src/util";
import * as vscode from "vscode";
import { Log } from "vscode-test-adapter-util";
import * as path from "path";
import { ItemFramework, ItemType, TestingTools } from "../../../src/util";

chai.use(chaiAsPromised);
chai.use(deepEqualInAnyOrder);

const testRepoPath = path.join(__dirname, "..", "..", "..", "..", "test", "testRepo");
const testRepoTestsPath = path.join(testRepoPath, "tests", "testthat");

suite("testthat/parser", () => {
    const controller = vscode.tests.createTestController("fake-controller", "Fake Controller");
    const workspaceFolder = <vscode.WorkspaceFolder>{
        uri: vscode.Uri.file(testRepoPath),
        name: "testRepo",
        index: 0,
    };
    const log = new Log("FakeExplorer", workspaceFolder, "Fake Explorer Log");

    const testItemData = new WeakMap<
        vscode.TestItem,
        { itemType: ItemType; itemFramework: ItemFramework }
    >();
    const tempFilePaths: String[] = [];

    const testingTools: TestingTools = {
        controller,
        log,
        testItemData,
        tempFilePaths,
        context: <vscode.ExtensionContext>{},
    };

    test("Tests are parsed from file", async () => {
        const TestItem = utils._unittestable.getOrCreateFile(
            ItemFramework.Testthat,
            testingTools,
            vscode.Uri.file(path.join(testRepoTestsPath, "test-email.R")),
            true
        );
        await parseTestsFromFile(testingTools, TestItem);
        let tests = TestItem.children;
        expect(tests.size).to.be.equal(3);
        let names: string[] = [];
        tests.forEach((test, collection) => {
            const id = test.id.replace(/[\\/]+/g, "/").split("/");
            names.push(id[id.length - 1]);
        });
        expect(names).to.be.deep.equalInAnyOrder([
            "test-email.R&EMAIL env var",
            "test-email.R&Email address",
            "test-email.R&Email address works",
        ]);
    });

    test("tree-sitter parser executes correctly", async () => {
        let matches = await parser._unittestable.findTests(
            vscode.Uri.file(path.join(testRepoTestsPath, "test-email.R"))
        );

        expect(matches).to.be.deep.equalInAnyOrder([
            {
                testLabel: "Email address works",
                testStartPosition: {
                    b: 0,
                    a: 3,
                },
                testEndPosition: {
                    b: 2,
                    a: 7,
                },
            },
            {
                testLabel: "EMAIL env var",
                testStartPosition: {
                    b: 0,
                    a: 9,
                },
                testEndPosition: {
                    b: 2,
                    a: 13,
                },
            },
            {
                testSuperLabel: "Email address",
                testLabel: "works",
                testStartPosition: {
                    b: 2,
                    a: 16,
                },
                testEndPosition: {
                    b: 4,
                    a: 20,
                },
                testSuperStartPosition: {
                    b: 0,
                    a: 15,
                },
                testSuperEndPosition: {
                    b: 2,
                    a: 27,
                },
            },
            {
                testSuperLabel: "Email address",
                testLabel: "got EMAIL env var",
                testStartPosition: {
                    b: 2,
                    a: 22,
                },
                testEndPosition: {
                    b: 4,
                    a: 26,
                },
                testSuperStartPosition: {
                    b: 0,
                    a: 15,
                },
                testSuperEndPosition: {
                    b: 2,
                    a: 27,
                },
            },
        ]);
    });

    test("Literal paste titles preserve escapes, separators and source positions", async () => {
        const document = await vscode.workspace.openTextDocument({
            content: String.raw`testthat::test_that(paste(
  "it's", # comments are not arguments
  'a "path"', "C:\\tmp"
), {})
test_that(paste0('it\'s', "\t\"quoted\""), {})
testthat::describe(base::paste("top", sep = "::", "level"), {
  testthat::it(paste0("a", "b"), {})
  it(paste("c", "d", sep = "\n"), {})
  it("plain\\title", {})
})`,
        });
        const matches = await parser._unittestable.findTests(document.uri);
        expect(matches.map((m) => [m.testSuperLabel, m.testLabel])).to.deep.equal([
            [undefined, `it's a "path" C:\\tmp`],
            [undefined, `it's\t"quoted"`],
            ["top::level", "ab"],
            ["top::level", "c\nd"],
            ["top::level", "plain\\title"],
        ]);
        expect(matches[0].testEndPosition.line).to.equal(3);
        expect(matches[2].testSuperStartPosition?.line).to.equal(5);
        expect(matches[2].testStartPosition.line).to.equal(6);
    });

    test("Dynamic and unsupported titles are skipped without losing literal siblings", async () => {
        const document = await vscode.workspace.openTextDocument({
            content: `test_that(paste("prefix", x), {})
test_that(paste0("prefix", get_name()), {})
test_that(paste("a", "b", sep = x), {})
test_that(paste("a", "b", sep = "", sep = "!"), {})
test_that(paste0("a", sep = "!"), {})
test_that(paste("a", , "b"), {})
test_that(paste("a", collapse = ""), {})
test_that(other::paste("a"), {})
describe(paste0("dynamic", x), { it("ignored", {}) })
describe("static", {
  it(paste(x, "suffix"), {})
  it("kept", {})
})`,
        });
        const matches = await parser._unittestable.findTests(document.uri);
        expect(matches.map((m) => [m.testSuperLabel, m.testLabel])).to.deep.equal([
            ["static", "kept"],
        ]);
    });

    controller.dispose();
});
