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
    const file = { uri, id: uri.path, children: [child] } as unknown as vscode.TestItem;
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

    test("Rscript receives spaced loader paths and drains output on nonzero close", async () => {
        const { run, file, states, output } = fixture();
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
                    `cat('{"type":"add_result","test":"sample","result":"success"}')\n` +
                        `cat('last diagnostic', file=stderr())\nquit(status=7)`
                );
                await assert.rejects(
                    new ProcessChannel(executable, [loader], cwd).start(run, file, false),
                    /code 7/
                );
                assert.ok(output().includes("last diagnostic"));
                assert.deepEqual(states, []);
            },
            { unsafeCleanup: true }
        );
    });
});
