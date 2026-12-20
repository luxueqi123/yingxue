// Plain prompts only need the document model, without loading TipTap's editor extensions.
import { ChangeSet } from "@tiptap/pm/changeset";
import { Schema, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { StepMap } from "@tiptap/pm/transform";

const textSchema = new Schema({ nodes: { doc: { content: "text*" }, text: {} } });
type TextEdit = { from: number; to: number; insert: string };
const plainDocument = (text: string) => textSchema.node("doc", null, text ? [textSchema.text(text)] : []);
const splitsSurrogate = (text: string, position: number) => position > 0 && position < text.length && /[\uD800-\uDBFF]/.test(text[position - 1]!) && /[\uDC00-\uDFFF]/.test(text[position]!);
const documentSplitsSurrogate = (doc: ProseMirrorNode, position: number) => position > 0 && position < doc.content.size && splitsSurrogate(doc.textBetween(position - 1, position + 1), 1);
export function canvasTextChanges(before: ProseMirrorNode, after: ProseMirrorNode) {
    const result: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
    for (const change of ChangeSet.create(before).addSteps(after, [new StepMap([0, before.content.size, after.content.size])], null).changes) {
        const start = documentSplitsSurrogate(before, change.fromA) || documentSplitsSurrogate(after, change.fromB) ? 1 : 0;
        const end = documentSplitsSurrogate(before, change.toA) || documentSplitsSurrogate(after, change.toB) ? 1 : 0;
        const range = { fromA: change.fromA - start, toA: change.toA + end, fromB: change.fromB - start, toB: change.toB + end };
        const previous = result.at(-1);
        if (previous && previous.toA >= range.fromA && previous.toB >= range.fromB) {
            previous.toA = Math.max(previous.toA, range.toA);
            previous.toB = Math.max(previous.toB, range.toB);
        } else result.push(range);
    }
    return result;
}

// The existing editor's bounded Myers diff also handles multiple edits in a
// single input. Expand UTF-16 boundaries so emoji are indivisible replacements.
export function canvasTextEdits(before: string, after: string): TextEdit[] {
    return canvasTextChanges(plainDocument(before), plainDocument(after)).map(({ fromA, toA, fromB, toB }) => ({ from: fromA, to: toA, insert: after.slice(fromB, toB) }));
}

export function mapCanvasTextOffset(before: string, after: string, offset: number) {
    let delta = 0;
    for (const edit of canvasTextEdits(before, after)) {
        if (offset < edit.from) break;
        if (offset <= edit.to) return edit.from + delta + edit.insert.length;
        delta += edit.insert.length - (edit.to - edit.from);
    }
    return Math.min(after.length, Math.max(0, offset + delta));
}

export function canvasRichTextChangeMap(before: ProseMirrorNode, after: ProseMirrorNode) {
    return new StepMap(canvasTextChanges(before, after).flatMap((change) => [change.fromA, change.toA - change.fromA, change.toB - change.fromB]));
}

// Delete only characters present in the common baseline. Concurrent insertions
// survive deletions/replacements, with committed text first at the same offset.
export function mergeCanvasText(before: string, remote: string, local: string): string {
    if (local === before || local === remote) return remote;
    if (remote === before) return local;
    const rawRemote = canvasTextEdits(before, remote),
        rawLocal = canvasTextEdits(before, local);
    // Conflicting word replacements must retain each new word, including any
    // baseline letters reused by the diff ("Original" -> "Local" keeps "al").
    const completeWords = (edits: TextEdit[], others: TextEdit[]) => {
        const ranges: { from: number; to: number }[] = [];
        for (const edit of edits) {
            let { from, to } = edit;
            if (
                /^[A-Za-z0-9_]+$/.test(edit.insert) &&
                /^[A-Za-z0-9_]+$/.test(before.slice(from, to)) &&
                others.some((other) => other.insert && other.to > other.from && from < other.to && to > other.from && Math.max(to - from, edit.insert.length, other.to - other.from, other.insert.length) > 1)
            ) {
                while (from > 0 && /[A-Za-z0-9_]/.test(before[from - 1]!)) from--;
                while (to < before.length && /[A-Za-z0-9_]/.test(before[to]!)) to++;
            }
            const previous = ranges.at(-1);
            if (previous && previous.to >= from) previous.to = Math.max(previous.to, to);
            else ranges.push({ from, to });
        }
        return ranges.map(({ from, to }) => {
            let cursor = from,
                insert = "";
            for (const edit of edits) {
                if (edit.from < from || edit.to > to) continue;
                insert += before.slice(cursor, edit.from) + edit.insert;
                cursor = edit.to;
            }
            return { from, to, insert: insert + before.slice(cursor, to) };
        });
    };
    const remoteEdits = completeWords(rawRemote, rawLocal),
        localEdits = completeWords(rawLocal, rawRemote);
    const edits = [...remoteEdits, ...localEdits.filter((edit) => !remoteEdits.some((other) => edit.from === other.from && edit.to === other.to && edit.insert === other.insert))].sort((a, b) => a.from - b.from);
    const output: string[] = [];
    let cursor = 0;
    for (const edit of edits) {
        if (edit.from > cursor) output.push(before.slice(cursor, edit.from));
        output.push(edit.insert);
        cursor = Math.max(cursor, edit.to);
    }
    output.push(before.slice(cursor));
    return output.join("");
}
