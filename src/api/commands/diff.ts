import * as vscode from "vscode";
import * as Path from "path";
import {
    runPerforceCommandIgnoringStdErr,
    splitIntoChunks,
    splitIntoLines,
} from "../CommandUtils";

export type ShelvedDiffOptions = {
    chnum: string;
    /**
     * Depot paths (without revisions) of the files to compare with the shelf
     */
    depotPaths: string[];
};

function normalizePath(path: string) {
    return Path.normalize(path).replace(/\\/g, "/").toLowerCase();
}

/**
 * Parses the output of `p4 diff -sa`, which contains a line per differing file.
 * Depending on the client / platform the line can contain depot paths, local paths,
 * or both, so collect every path-like token we can find.
 */
function parseDiffOutput(output: string): Set<string> {
    const paths = new Set<string>();
    for (const rawLine of splitIntoLines(output)) {
        const line = rawLine.trim().replace(/^====\s*/, "");
        if (!line) {
            continue;
        }
        const tokens = line.split(/\s+/);
        const depotPaths = tokens
            .filter((token) => token.startsWith("//"))
            .map((token) => {
                // //depot/path#rev or //depot/path@=change
                let path = token;
                const hash = path.indexOf("#");
                if (hash >= 0) {
                    path = path.slice(0, hash);
                }
                const shelveRev = path.indexOf("@=");
                if (shelveRev >= 0) {
                    path = path.slice(0, shelveRev);
                }
                return path;
            });
        if (depotPaths.length > 0) {
            depotPaths.forEach((path) => paths.add(path));
            continue;
        }
        for (const token of tokens) {
            if (
                token.startsWith("/") ||
                /^[a-zA-Z]:[\\/]/.test(token) // windows drive letter
            ) {
                paths.add(normalizePath(token));
            }
        }
    }
    return paths;
}

/**
 * Returns the set of depot paths whose workspace content differs from the
 * shelved revision of the given changelist.
 *
 * If the command fails for a chunk of files, those files are assumed to be
 * different so that they are not hidden from the SCM view.
 */
export async function getFilesDifferentFromShelved(
    resource: vscode.Uri,
    options: ShelvedDiffOptions
): Promise<Set<string>> {
    if (options.depotPaths.length === 0) {
        return new Set();
    }

    const chunks = splitIntoChunks(options.depotPaths);
    const outputs = await Promise.all(
        chunks.map(async (paths) => {
            const fileSpecs = paths.map((path) => `${path}@=${options.chnum}`);
            try {
                return await runPerforceCommandIgnoringStdErr(
                    resource,
                    "diff",
                    ["-sa", "-t", ...fileSpecs],
                    true
                );
            } catch {
                // Don't hide files if the comparison fails
                return paths.join("\n");
            }
        })
    );

    return parseDiffOutput(outputs.join("\n"));
}
