import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"

// The test runs from traceguard-extension/ through npm, but allow running it
// from the repository root as well.
const projectRoot = existsSync(resolve(process.cwd(), "src/components"))
    ? process.cwd()
    : resolve(process.cwd(), "traceguard-extension")

const MAX_COPY_LENGTH = 200
const MAX_SETTINGS_LENGTH = 80
const MAX_DESCRIPTION_LENGTH = 140
const MAX_NOTE_LENGTH = 90
const MAX_HIGHLIGHT_LENGTH = 100
const MAX_OBJECT_DESCRIPTION_LENGTH = 140

function collect(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
            if (name === "assets") continue
            collect(path, out)
        } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && name !== "translations.ts") {
            out.push(path)
        }
    }
    return out
}

const files = collect(resolve(projectRoot, "src"))
const rel = (file: string) => relative(projectRoot, file).split("\\").join("/")

function parse(file: string): ts.SourceFile {
    const source = readFileSync(file, "utf8")
    return ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
}

function lineOf(sf: ts.SourceFile, node: ts.Node): number {
    return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
}

function literalText(node: ts.Node | undefined): string | null {
    if (!node) return null
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
    return null
}

function callText(node: ts.CallExpression): string | null {
    const isTranslate =
        (ts.isIdentifier(node.expression) && node.expression.text === "t") ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "t")
    return isTranslate ? literalText(node.arguments[0]) : null
}

function collectTCalls(root: ts.Node, sf: ts.SourceFile, out: { value: string; line: number }[] = []) {
    if (ts.isCallExpression(root)) {
        const value = callText(root)
        if (value !== null) out.push({ value, line: lineOf(sf, root) })
    }
    ts.forEachChild(root, (child) => collectTCalls(child, sf, out))
    return out
}

function collectJsxCopy(root: ts.Node, sf: ts.SourceFile, out: { value: string; line: number }[] = []) {
    if (ts.isJsxText(root)) {
        const value = root.text.replace(/\s+/g, " ").trim()
        if (value) out.push({ value, line: lineOf(sf, root) })
        return out
    }
    if (ts.isJsxExpression(root)) {
        const value = literalText(root.expression)
        if (value !== null) out.push({ value, line: lineOf(sf, root) })
        return out
    }
    ts.forEachChild(root, (child) => collectJsxCopy(child, sf, out))
    return out
}

function collectVariableStrings(sf: ts.SourceFile, variableName: string) {
    const out: { value: string; line: number; path: string }[] = []
    const collectStrings = (child: ts.Node, path: string) => {
        if (ts.isPropertyAssignment(child)) {
            const key = ts.isIdentifier(child.name) || ts.isStringLiteral(child.name)
                ? child.name.text
                : String(out.length)
            const nextPath = `${path}.${key}`
            if (child.initializer) collectStrings(child.initializer, nextPath)
            return
        }
        if (ts.isArrayLiteralExpression(child)) {
            child.elements.forEach((element, index) => collectStrings(element, `${path}.${index}`))
            return
        }
        const value = literalText(child)
        if (value !== null) {
            out.push({ value, line: lineOf(sf, child), path })
            return
        }
        ts.forEachChild(child, (nested) => collectStrings(nested, path))
    }
    const visit = (node: ts.Node) => {
        if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.name.text === variableName &&
            node.initializer
        ) {
            collectStrings(node.initializer, variableName)
        }
        ts.forEachChild(node, visit)
    }
    visit(sf)
    return out
}

describe("copy length guards", () => {
    it("keeps user-facing copy at or below 200 characters", () => {
        const offenders: string[] = []
        for (const file of files) {
            const sf = parse(file)
            for (const entry of collectTCalls(sf, sf)) {
                if (entry.value.length > MAX_COPY_LENGTH) {
                    offenders.push(`${rel(file)}:${entry.line} (${entry.value.length}) ${entry.value}`)
                }
            }
            if (file.endsWith("help.tsx")) {
                for (const entry of collectVariableStrings(sf, "helpText")) {
                    if (entry.value.length > MAX_COPY_LENGTH) {
                        offenders.push(`${rel(file)}:${entry.line} (${entry.value.length}) ${entry.value}`)
                    }
                }
            }
        }
        expect(offenders).toEqual([])
    })

    it("keeps raw JSX copy and accessible labels within the standard limit", () => {
        const offenders: string[] = []
        for (const file of files.filter((candidate) => candidate.endsWith(".tsx"))) {
            const sf = parse(file)
            const visit = (node: ts.Node) => {
                if (ts.isJsxText(node)) {
                    const value = node.text.replace(/\s+/g, " ").trim()
                    if (value.length > MAX_COPY_LENGTH) {
                        offenders.push(`${rel(file)}:${lineOf(sf, node)} (${value.length}) ${value}`)
                    }
                }
                if (
                    ts.isJsxExpression(node) &&
                    node.expression &&
                    (ts.isStringLiteral(node.expression) || ts.isNoSubstitutionTemplateLiteral(node.expression)) &&
                    node.expression.text.length > MAX_COPY_LENGTH
                ) {
                    offenders.push(
                        `${rel(file)}:${lineOf(sf, node)} expression (${node.expression.text.length}) ${node.expression.text}`
                    )
                }
                if (
                    ts.isJsxAttribute(node) &&
                    ts.isIdentifier(node.name) &&
                    ["title", "aria-label", "placeholder", "alt", "label"].includes(node.name.text) &&
                    node.initializer
                ) {
                    const value = ts.isJsxExpression(node.initializer)
                        ? literalText(node.initializer.expression)
                        : literalText(node.initializer)
                    if (value !== null && value.length > MAX_COPY_LENGTH) {
                        offenders.push(`${rel(file)}:${lineOf(sf, node)} ${node.name.text} (${value.length}) ${value}`)
                    }
                }
                ts.forEachChild(node, visit)
            }
            visit(sf)
        }
        expect(offenders).toEqual([])
    })

    it("keeps settings copy short enough to scan in one row", () => {
        const settingsFile = files.find((file) => rel(file) === "src/components/traceguard/settings-modal.tsx")
        expect(settingsFile, "settings-modal.tsx should exist").toBeTruthy()
        const sf = parse(settingsFile!)
        const offenders = collectTCalls(sf, sf)
            .filter((entry) => entry.value.length > MAX_SETTINGS_LENGTH)
            .map((entry) => `${rel(settingsFile!)}:${entry.line} (${entry.value.length}) ${entry.value}`)
        expect(offenders).toEqual([])
    })

    it("keeps page, card, and dialog descriptions concise", () => {
        const offenders: string[] = []
        for (const file of files.filter((candidate) => candidate.endsWith(".tsx"))) {
            const sf = parse(file)
            const visit = (node: ts.Node) => {
                if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
                    const name = node.name.text
                    if ((name === "description" || name === "note") && node.initializer) {
                        const limit = name === "note" ? MAX_NOTE_LENGTH : MAX_DESCRIPTION_LENGTH
                        for (const entry of collectTCalls(node.initializer, sf)) {
                            if (entry.value.length > limit) {
                                offenders.push(`${rel(file)}:${entry.line} ${name} (${entry.value.length}) ${entry.value}`)
                            }
                        }
                        const literal = ts.isJsxExpression(node.initializer)
                            ? literalText(node.initializer.expression)
                            : literalText(node.initializer)
                        if (literal !== null && literal.length > limit) {
                            offenders.push(`${rel(file)}:${lineOf(sf, node)} ${name} (${literal.length}) ${literal}`)
                        }
                    }
                }
                if (ts.isJsxElement(node)) {
                    const tag = node.openingElement.tagName.getText(sf)
                    if (tag === "CardDescription" || tag === "AlertDialogDescription" || tag === "DialogDescription" || tag === "SectionDescription") {
                        const entries = [...collectTCalls(node, sf), ...collectJsxCopy(node, sf)]
                        for (const entry of entries) {
                            if (entry.value.length > MAX_DESCRIPTION_LENGTH) {
                                offenders.push(`${rel(file)}:${entry.line} <${tag}> (${entry.value.length}) ${entry.value}`)
                            }
                        }
                    }
                }
                ts.forEachChild(node, visit)
            }
            visit(sf)
        }
        expect(offenders).toEqual([])
    })

    it("keeps privacy policy highlight descriptions short", () => {
        const policyFile = files.find((file) => rel(file) === "src/components/traceguard/pages/privacy-policy.tsx")
        expect(policyFile, "privacy-policy.tsx should exist").toBeTruthy()
        const sf = parse(policyFile!)
        const offenders = collectVariableStrings(sf, "HIGHLIGHTS")
            .filter((entry) => entry.value.length > MAX_HIGHLIGHT_LENGTH)
            .map((entry) => `${rel(policyFile!)}:${entry.line} (${entry.value.length}) ${entry.value}`)
        expect(offenders).toEqual([])
    })

    it("keeps object description and note fields concise", () => {
        const offenders: string[] = []
        for (const file of files) {
            const sf = parse(file)
            const visit = (node: ts.Node) => {
                if (
                    ts.isPropertyAssignment(node) &&
                    ts.isIdentifier(node.name) &&
                    (node.name.text === "description" || node.name.text === "note")
                ) {
                    const value = literalText(node.initializer)
                    if (value !== null && value.length > MAX_OBJECT_DESCRIPTION_LENGTH) {
                        offenders.push(`${rel(file)}:${lineOf(sf, node)} ${node.name.text} (${value.length}) ${value}`)
                    }
                }
                ts.forEachChild(node, visit)
            }
            visit(sf)
        }
        expect(offenders).toEqual([])
    })

    it("keeps help descriptions short and help answers readable", () => {
        const helpFile = files.find((file) => rel(file) === "src/components/traceguard/pages/help.tsx")
        expect(helpFile, "help.tsx should exist").toBeTruthy()
        const sf = parse(helpFile!)
        const entries = collectVariableStrings(sf, "helpText")
        const descriptionPaths = /^helpText\.(?:intro|learn|practical|searchEmpty|.*Description)$/
        const offenders = entries
            .filter((entry) => descriptionPaths.test(entry.path) && entry.value.length > MAX_DESCRIPTION_LENGTH)
            .map((entry) => `${entry.path} (${entry.value.length}) ${entry.value}`)
        expect(offenders).toEqual([])
    })
})
