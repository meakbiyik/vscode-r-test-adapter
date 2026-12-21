import * as vscode from "vscode";
import * as path from "path";
import Parser = require("web-tree-sitter");
import { encodeNodeId } from "../util";
import { ItemFramework, ItemType, TestingTools } from "../util";

const wasmPath = path.join(__dirname, "..", "..", "..", "bin", "tree-sitter-r.wasm");
let R: Parser.Language;

async function prepareParser(): Promise<Parser> {
    await Parser.init();
    const parser = new Parser();
    R = await Parser.Language.load(wasmPath);
    parser.setLanguage(R);
    return parser;
}

let parser = prepareParser();

async function parseTestsFromFile(
    testingTools: TestingTools,
    file: vscode.TestItem
): Promise<void> {
    let uri = file.uri!;
    let matches;
    try {
        matches = await findTests(uri);
    } catch (error) {
        testingTools.log.error(error);
        return;
    }

    let tests: Map<string, vscode.TestItem> = new Map();
    for (const match of matches) {
        if (match === undefined) continue;

        let testItem = testingTools.controller.createTestItem(
            encodeNodeId(uri.fsPath, match.testLabel, match.testSuperLabel),
            match.testLabel,
            uri
        );
        testingTools.testItemData.set(testItem, {
            itemType: ItemType.TestCase,
            itemFramework: ItemFramework.Testthat,
        });
        testItem.range = new vscode.Range(match.testStartPosition, match.testEndPosition);

        if (match.testSuperLabel === undefined) {
            tests.set(match.testLabel, testItem);
        } else {
            if (tests.has(match.testSuperLabel)) {
                tests.get(match.testSuperLabel)!.children.add(testItem);
            } else {
                let supertestItem = testingTools.controller.createTestItem(
                    encodeNodeId(uri.fsPath, match.testSuperLabel),
                    match.testSuperLabel,
                    uri
                );
                testingTools.testItemData.set(supertestItem, {
                    itemType: ItemType.TestCase,
                    itemFramework: ItemFramework.Testthat,
                });
                supertestItem.range = new vscode.Range(
                    match.testSuperStartPosition!,
                    match.testSuperEndPosition!
                );
                supertestItem.children.add(testItem);
                tests.set(match.testSuperLabel, supertestItem);
            }
        }
    }

    file.children.replace([...tests.values()]);
    return;
}

const escapes: Record<string, string> = {
    "\\": "\\",
    '"': '"',
    "'": "'",
    n: "\n",
    r: "\r",
    t: "\t",
    a: "\x07",
    b: "\b",
    f: "\f",
    v: "\v",
};

function literalString(node: Parser.SyntaxNode): string | undefined {
    if (node.type !== "string" || node.hasError()) return undefined;
    const text = node.text.replace(/\r\n/g, "\n");
    if (text[0] !== '"' && text[0] !== "'") return undefined;
    let result = "";
    for (let i = 1; i < text.length - 1; i++) {
        if (text[i] === "\\") {
            const rest = text.slice(i);
            const unicode =
                /^\\(?:u(?:[\da-fA-F]{1,4}|\{[\da-fA-F]{1,4}\})|U(?:[\da-fA-F]{1,8}|\{[\da-fA-F]{1,8}\}))/.exec(
                    rest
                );
            if (unicode) {
                const point = parseInt(unicode[0].slice(2).replace(/[{}]/g, ""), 16);
                if (!point || point > 0x10ffff) return undefined;
                result += String.fromCodePoint(point);
                i += unicode[0].length - 1;
                continue;
            }
            // Octal and hex escapes represent bytes, including multibyte UTF-8.
            const bytes = /^(?:\\(?:x[\da-fA-F]{1,2}|[0-7]{1,3}))+/.exec(rest);
            if (bytes) {
                const values = bytes[0]
                    .slice(1)
                    .split("\\")
                    .map((value) =>
                        value.startsWith("x") ? parseInt(value.slice(1), 16) : parseInt(value, 8)
                    );
                if (values.some((value) => !value || value > 255)) return undefined;
                result += Buffer.from(values).toString("utf8");
                i += bytes[0].length - 1;
                continue;
            }
            const escaped = escapes[text[++i]];
            if (escaped === undefined) return undefined;
            result += escaped;
        } else {
            result += text[i];
        }
    }
    return result;
}

function testTitle(node: Parser.SyntaxNode): string | undefined {
    // The query can also match later arguments. Never take a body as a title.
    const parent = node.parent;
    if (!parent?.childForFieldName("value")?.equals(node)) return undefined;
    const first = parent.children.find((token) => token.type !== "comment");
    if (!first?.equals(node) && first?.text !== "desc" && first?.text !== "description") {
        return undefined;
    }
    if (node.type === "string") return literalString(node);
    const name = node.childForFieldName("function")?.text;
    const args = node.childForFieldName("arguments");
    if (!args || node.hasError()) return undefined;
    const isPaste = name === "paste" || name === "base::paste";
    if (!isPaste && name !== "paste0" && name !== "base::paste0") return undefined;

    // Keep comma tokens so missing arguments cannot silently disappear.
    const argumentsList: Parser.SyntaxNode[][] = [[]];
    for (const token of args.children) {
        if (token.type === "comment") continue;
        if (token.type === ",") argumentsList.push([]);
        else argumentsList[argumentsList.length - 1].push(token);
    }

    const parts: string[] = [];
    let separator: string | undefined;
    for (const argument of argumentsList) {
        if (argument.length === 1) {
            const value = literalString(argument[0]);
            if (value === undefined) return undefined;
            parts.push(value);
        } else if (
            isPaste &&
            separator === undefined &&
            argument.length === 3 &&
            argument[0].text === "sep" &&
            argument[1].type === "="
        ) {
            separator = literalString(argument[2]);
            if (separator === undefined) return undefined;
        } else {
            return undefined;
        }
    }
    return parts.length ? parts.join(separator ?? (isPaste ? " " : "")) : undefined;
}

async function findTests(uri: vscode.Uri) {
    const parserResolved = await parser;
    return vscode.workspace.openTextDocument(uri).then(
        (document: vscode.TextDocument) => {
            const tree = parserResolved.parse(document.getText());
            const query = R.query(
                `
                (call 
                    function: [
                        (identifier) @_function.name 
                        (namespace_get 
                            function: (identifier) @_function.name 
                        )
                    ] (#eq? @_function.name "test_that")
                    arguments: 
                        (arguments 
                            value: [(string) (call)] @label
                            value: (_)
                        )
                ) @call
                
                (call 
                    function: [
                        (identifier) @_superfunction.name 
                        (namespace_get 
                            function: (identifier) @_superfunction.name 
                        ) 
                    ] (#eq? @_superfunction.name "describe")
                    arguments: 
                        (arguments 
                            value: [(string) (call)] @superlabel
                            value: (_
                                (call
                                    function: [
                                        (identifier) @_function.name 
                                        (namespace_get 
                                            function: (identifier) @_function.name 
                                        ) 
                                    ] (#eq? @_function.name "it")
                                    arguments: 
                                        (arguments 
                                            value: [(string) (call)] @label
                                            value: (_)
                                        )
                                ) @call 
                            )
                        )
                ) @supercall
                `
            );
            const raw_matches = query.matches(tree.rootNode);
            const toVSCodePosition = (pos: any) => new vscode.Position(pos.row, pos.column);

            let matches = [];

            for (const match of raw_matches) {
                const testLabel = testTitle(match.captures[match.pattern === 0 ? 2 : 5].node);
                if (testLabel === undefined) continue;
                if (match.pattern === 0) {
                    matches.push({
                        testLabel,
                        testStartPosition: toVSCodePosition(match.captures[0].node.startPosition),
                        testEndPosition: toVSCodePosition(match.captures[0].node.endPosition),
                    });
                } else {
                    const testSuperLabel = testTitle(match.captures[2].node);
                    if (testSuperLabel === undefined) continue;
                    matches.push({
                        testSuperLabel,
                        testSuperStartPosition: toVSCodePosition(
                            match.captures[0].node.startPosition
                        ),
                        testSuperEndPosition: toVSCodePosition(match.captures[0].node.endPosition),
                        testLabel,
                        testStartPosition: toVSCodePosition(match.captures[3].node.startPosition),
                        testEndPosition: toVSCodePosition(match.captures[3].node.endPosition),
                    });
                }
            }

            return matches;
        },
        (reason: any) => {
            throw reason;
        }
    );
}

export default parseTestsFromFile;

const _unittestable = {
    findTests,
};
export { _unittestable };
