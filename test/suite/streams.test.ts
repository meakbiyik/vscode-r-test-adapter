import { strict as assert } from "assert";
import { promises as fs } from "fs";
import * as path from "path";
import * as tmp from "tmp-promise";
import * as vscode from "vscode";
import { ProcessChannel, VSCodeEventStream } from "../../src/streams";
import { encodeNodeId, getDevtoolsVersion, getRscriptCommand, TestingTools } from "../../src/util";

class ChunkChannel extends VSCodeEventStream {
    constructor(private chunks: string[]) {
        super();
    }

    protected async execute(stdout: (chunk: string) => void, stderr: (chunk: string) => void) {
        this.chunks.forEach(stdout);
        stderr("std");
        stderr("err");
    }
}

function fixture() {
    const uri = vscode.Uri.file(path.resolve("test sample.R"));
    const child = {
        uri,
        id: encodeNodeId(uri.fsPath, "sample"),
        children: [],
    } as unknown as vscode.TestItem;
    const later = { ...child, id: encodeNodeId(uri.fsPath, "later") };
    const file = { uri, id: uri.path, children: [child, later] } as unknown as vscode.TestItem;
    const states: string[] = [];
    let output = "";
    const run = {
        appendOutput(text: string) {
            output += text;
        },
        started() {},
        passed(item: vscode.TestItem) {
            states.push(`passed ${item.id}`);
        },
        skipped(item: vscode.TestItem) {
            states.push(`skipped ${item.id}`);
        },
        failed(item: vscode.TestItem) {
            states.push(`failed ${item.id}`);
        },
        errored(item: vscode.TestItem) {
            states.push(`errored ${item.id}`);
        },
    } as unknown as vscode.TestRun;
    return { child, file, states, run, output: () => output };
}

suite("streams", () => {
    test("split CRLF, coalesced records, ordinary JSON and unterminated tails", async () => {
        const { run, file, child, states, output } = fixture();
        await new ChunkChannel([
            "hello\r",
            '\n{"type":"log"}\n42\n{"type":"add_',
            'result","test":{},"result":"warning","message":"setup"}\r\n' +
                '{"type":"add_result","test":"sample","result":"success"}\n' +
                '{"type":"add_result","result":"error","message":"teardown"}',
        ]).start(run, file, false);
        assert.deepEqual(states, [`errored ${file.id}`, `passed ${child.id}`]);
        assert.ok(output().includes('hello\r\n{"type":"log"}\r\n42\r\n'));
        assert.ok(output().includes("stderr"));
        assert.ok(output().includes("Warning: setup"));
        assert.ok(output().includes("Error: teardown"));
        assert.ok(!output().includes("[object Object]"));
    });

    test("split reporter markers separate ordinary output from coalesced records", async () => {
        const { run, file, child, states, output } = fixture();
        await new ChunkChannel([
            "\nprogressVSCODE_R_",
            'TEST:{"type":"add_result","test":"sample","result":"error","message":"oops"}\r',
            '\nVSCODE_R_TEST:{"type":"end_test","test":"sample"}\n' +
                'VSCODE_R_TEST:{"type":"add_result","test":"sample","result":"success"}\n',
        ]).start(run, file, false);
        assert.deepEqual(states, [`errored ${child.id}`]);
        assert.ok(output().startsWith("\r\nprogress\r\n"));
        assert.ok(output().includes("Error: oops"));
    });

    test("malformed records remain ordinary output and cannot set outcomes", async () => {
        const { run, file, states, output } = fixture();
        const lines = [
            '{"type":"start_test","test":"sample","result":true}',
            '{"type":"start_test","test":"sample","result":"success"}',
            '{"type":"add_result","test":42,"result":"failure"}',
            'VSCODE_R_TEST:{"type":"add_result","test":"sample","result":true}',
        ];
        await new ChunkChannel([lines.join("\n")]).start(run, file, false);
        assert.deepEqual(states, []);
        assert.ok(output().startsWith(lines.join("\r\n")));
    });

    test("unknown labels and tinytest aggregate through end_test", async () => {
        for (const tinytest of [false, true]) {
            const { run, file, states } = fixture();
            await new ChunkChannel([
                '{"type":"add_result","test":"unknown","result":"success"}\n',
                '{"type":"end_test","test":"unknown"}\n',
                '{"type":"add_result","test":"unknown","result":"error"}',
            ]).start(run, file, tinytest);
            assert.deepEqual(states, [`errored ${file.id}`]);
        }
    });

    test("single test ignores substring matches but retains file warnings over later success", async () => {
        const { run, child, states, output } = fixture();
        await new ChunkChannel([
            '{"type":"add_result","test":"amp","result":"error","message":"unrelated"}\n',
            '{"type":"add_result","test":null,"result":"warning","message":"setup"}\n',
            '{"type":"add_result","test":"sample","result":"success"}',
        ]).start(run, child, false);
        assert.deepEqual(states, [`failed ${child.id}`]);
        assert.ok(!output().includes("unrelated"));
    });

    test("tinytest path labels target the file and keep earlier failures", async () => {
        const { run, file, states, output } = fixture();
        await new ChunkChannel([
            '{"type":"add_result","test":"C:/test.R","result":"failure","location":"test.R:3:4","message":"oops"}\n',
            '{"type":"add_result","test":"C:/test.R","result":"success"}',
        ]).start(run, file, true);
        assert.deepEqual(states, [`failed ${file.id}`]);
        assert.ok(output().includes("Failure: oops"));
    });

    test("unnamed assertions cannot pass an unrelated single test", async () => {
        const { run, child, states } = fixture();
        await new ChunkChannel(['{"type":"add_result","test":{},"result":"success"}']).start(
            run,
            child,
            false
        );
        assert.deepEqual(states, []);
    });

    test("bundled reporter preserves failures after cat without a newline", async () => {
        const { run, file, child, states, output } = fixture();
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        const cwd = {
            uri: vscode.Uri.file(path.resolve(__dirname, "../../..")),
        } as vscode.WorkspaceFolder;
        const script =
            "library(testthat); source('src/testthat/reporter/R/reporter-vscode.R'); " +
            "with_reporter(VSCodeReporter, test_that('sample', {" +
            "expect_true(TRUE); cat('progress'); expect_true(FALSE)}))";
        await new ProcessChannel(executable, ["--vanilla", "-e", script], cwd).start(
            run,
            file,
            false
        );
        assert.deepEqual(states, [`failed ${child.id}`]);
        assert.ok(output().includes("progress\r\n"));
        assert.ok(output().includes("Failure:"));
    });

    test("version probe ignores numeric and unterminated profile output", async () => {
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        const expected = await getDevtoolsVersion(tools, executable);
        await tmp.withFile(async ({ path: profile }) => {
            await fs.writeFile(profile, `cat('99.88.77\\nloading')\n`);
            const previous = process.env.R_PROFILE_USER;
            try {
                process.env.R_PROFILE_USER = profile;
                assert.deepEqual(await getDevtoolsVersion(tools, executable), expected);
            } finally {
                if (previous === undefined) delete process.env.R_PROFILE_USER;
                else process.env.R_PROFILE_USER = previous;
            }
        });
    });

    test("Rscript receives spaced loader paths and drains output on nonzero close", async () => {
        const { run, file, child, states, output } = fixture();
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        await tmp.withDir(
            async ({ path: dir }) => {
                const cwd = { uri: vscode.Uri.file(dir) } as vscode.WorkspaceFolder;
                const loader = path.join(dir, "test loader & spaces.R");
                const missing = path.join(dir, "missing Rscript");
                await assert.rejects(getDevtoolsVersion(tools, missing), /ENOENT/);
                await assert.rejects(
                    new ProcessChannel(missing, [], cwd).start(run, file, false),
                    /ENOENT/
                );
                await fs.writeFile(
                    loader,
                    `cat('{"type":"add_result","test":"sample","result":"success"}\\n')\n` +
                        `cat('{"type":"end_test","test":"sample"}\\n')\n` +
                        `cat('{"type":"add_result","test":"later","result":"success"}')\n` +
                        `cat('last diagnostic', file=stderr())\nquit(status=7)`
                );
                await assert.rejects(
                    new ProcessChannel(executable, [loader], cwd).start(run, file, false),
                    /code 7/
                );
                assert.ok(output().includes("last diagnostic"));
                assert.deepEqual(states, [`passed ${child.id}`]);
            },
            { unsafeCleanup: true }
        );
    });
});
