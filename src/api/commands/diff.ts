import * as vscode from "vscode";
import * as Path from "path";
import {
    runPerforceCommandIgnoringStdErr,
    splitIntoChunks,
    splitIntoLines,
} from "../CommandUtils";

export type ShelvedDiffFile = {
    /**
     * Depot path without a revision
     */
    depotPath: string;
    /**
     * Local workspace path, if known
     */
    localPath?: string;
};

export type ShelvedDiffOptions = {
    chnum: string;
    files: ShelvedDiffFile[];
};

export function normalizeDiffPath(path: string) {
    return Path.normalize(path).replace(/\\/g, "/").toLowerCase();
}

function stripRevision(path: string) {
    // //depot/path#rev or //depot/path@=change
    let result = path;
    const hash = result.indexOf("#");
    if (hash >= 0) {
        result = result.slice(0, hash);
    }
    const shelveRev = result.indexOf("@=");
    if (shelveRev >= 0) {
        result = result.slice(0, shelveRev);
    }
    return result;
}

/**
 * Parses the output of `p4 diff -Od -ds`. The summary format emits a header
 * line per differing file (for example
 * `==== //depot/path#rev - /local/path ====`) followed by a count of the
 * changes. Map local paths back to depot paths where possible.
 */
function parseDiffOutput(output: string, localToDepot: Map<string, string>): Set<string> {
    const paths = new Set<string>();
    for (const rawLine of splitIntoLines(output)) {
        const line = rawLine
            .trim()
            .replace(/^====\s*/, "")
            .replace(/\s*====$/, "");
        if (!line) {
            continue;
        }

        const depotMatches = line.match(/\/\/[^\s#]+(?:#\d+)?/g);
        if (depotMatches) {
            depotMatches.forEach((match) => paths.add(stripRevision(match)));
            continue;
        }

        // Treat the whole line as a local path so paths containing spaces work
        if (line.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(line)) {
            const normalized = normalizeDiffPath(line);
            paths.add(localToDepot.get(normalized) ?? normalized);
        }
    }
    return paths;
}

/**
 * Returns the set of depot paths whose workspace content differs from the
 * shelved revision of the given changelist.
 *
 * `-Od` limits the output to files that differ, and `-ds` reports a header
 * for every differing file, including added files that have no synced
 * revision (`-sa` only reports "file(s) not on client" for those). `-t`
 * forces the comparison for filetypes that are not plain text.
 *
 * If the command fails for a chunk of files, those files are assumed to be
 * different so that they are not hidden from the SCM view.
 */
export async function getFilesDifferentFromShelved(
    resource: vscode.Uri,
    options: ShelvedDiffOptions
): Promise<Set<string>> {
    if (options.files.length === 0) {
        return new Set();
    }

    const localToDepot = new Map<string, string>();
    for (const file of options.files) {
        if (file.localPath) {
            localToDepot.set(normalizeDiffPath(file.localPath), file.depotPath);
        }
    }

    const chunks = splitIntoChunks(options.files);
    const outputs = await Promise.all(
        chunks.map(async (files) => {
            const fileSpecs = files.map((file) => `${file.depotPath}@=${options.chnum}`);
            try {
                return await runPerforceCommandIgnoringStdErr(
                    resource,
                    "diff",
                    ["-Od", "-ds", "-t", ...fileSpecs],
                    true
                );
            } catch {
                // Don't hide files if the comparison fails
                return files.map((file) => file.depotPath).join("\n");
            }
        })
    );

    return parseDiffOutput(outputs.join("\n"), localToDepot);
}
