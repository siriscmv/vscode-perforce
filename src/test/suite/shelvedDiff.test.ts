import { expect } from "chai";
import * as sinon from "sinon";
import * as vscode from "vscode";
import { PerforceService } from "../../PerforceService";
import { getFilesDifferentFromShelved } from "../../api/commands/diff";

describe("getFilesDifferentFromShelved (integration)", () => {
    afterEach(() => {
        sinon.restore();
    });

    it("Maps local paths from p4 diff back to depot paths", async () => {
        const execute = sinon
            .stub(PerforceService, "execute")
            .callsFake((_resource, _command, callback) => {
                setImmediate(() => {
                    callback(null, "/workspace/a.txt\n", "");
                });
            });

        const result = await getFilesDifferentFromShelved(vscode.Uri.file("/tmp"), {
            chnum: "10",
            files: [
                {
                    depotPath: "//depot/testArea/a.txt",
                    localPath: "/workspace/a.txt",
                },
                {
                    depotPath: "//depot/testArea/b.txt",
                    localPath: "/workspace/b.txt",
                },
            ],
        });

        expect([...result]).to.deep.equal(["//depot/testArea/a.txt"]);
        expect(execute.lastCall.args[1]).to.equal("diff");
        expect(execute.lastCall.args[3]).to.deep.equal([
            "-sa",
            "-t",
            "//depot/testArea/a.txt@=10",
            "//depot/testArea/b.txt@=10",
        ]);
    });

    it("Handles depot paths in the output", async () => {
        sinon
            .stub(PerforceService, "execute")
            .callsFake((_resource, _command, callback) => {
                setImmediate(() => {
                    callback(null, "//depot/testArea/a.txt#2 - /workspace/a.txt\n", "");
                });
            });

        const result = await getFilesDifferentFromShelved(vscode.Uri.file("/tmp"), {
            chnum: "10",
            files: [
                {
                    depotPath: "//depot/testArea/a.txt",
                    localPath: "/workspace/a.txt",
                },
            ],
        });

        expect([...result]).to.deep.equal(["//depot/testArea/a.txt"]);
    });

    it("Returns all paths if the diff command fails", async () => {
        sinon
            .stub(PerforceService, "execute")
            .callsFake((_resource, _command, callback) => {
                setImmediate(() => {
                    callback(new Error("command failed"), "", "");
                });
            });

        const result = await getFilesDifferentFromShelved(vscode.Uri.file("/tmp"), {
            chnum: "10",
            files: [
                { depotPath: "//depot/a", localPath: "/workspace/a" },
                { depotPath: "//depot/b", localPath: "/workspace/b" },
            ],
        });

        expect([...result]).to.have.members(["//depot/a", "//depot/b"]);
    });
});
