import type { Schema } from "@tiptap/pm/model";
import { StepMap, Transform } from "@tiptap/pm/transform";
import { getSchema } from "@tiptap/core";
import { createCanvasRichTextExtensions } from "./canvas-rich-text";
import { canvasTextChanges } from "./canvas-plain-text-merge";

export { canvasTextEdits, mapCanvasTextOffset, canvasRichTextChangeMap, mergeCanvasText } from "./canvas-plain-text-merge";

let richSchema: Schema | undefined;

// Rebase structured editor slices, rather than merging the plain text and
// richText copies separately. This retains paragraph structure and marks.
export function mergeCanvasRichText(before: Record<string, unknown>, remote: Record<string, unknown>, local: Record<string, unknown>) {
    const schema = richSchema ??= getSchema(createCanvasRichTextExtensions());
    const base = schema.nodeFromJSON(before);
    const incoming = schema.nodeFromJSON(remote);
    const edited = schema.nodeFromJSON(local);
    base.check(); incoming.check(); edited.check();
    const remoteChanges = canvasTextChanges(base, incoming);
    const localChanges = canvasTextChanges(base, edited);
    const remoteMap = new StepMap(remoteChanges.flatMap((change) => [change.fromA, change.toA - change.fromA, change.toB - change.fromB]));
    const localMap = new StepMap(localChanges.flatMap((change) => [change.fromA, change.toA - change.fromA, change.toB - change.fromB]));
    const transform = new Transform(incoming);
    const map = (position: number, association: number) => transform.mapping.map(remoteMap.map(position, association), association);
    for (const edit of [...localChanges].reverse()) {
        if (remoteChanges.some((other) => edit.fromA === other.fromA && edit.toA === other.toA && incoming.slice(other.fromB, other.toB).eq(edited.slice(edit.fromB, edit.toB)))) continue;
        let cursor = edit.fromA;
        const deletions: [number, number][] = [];
        for (const other of remoteChanges) {
            if (other.toA < cursor || other.fromA > edit.toA) continue;
            if (other.fromA > cursor) deletions.push([cursor, Math.min(other.fromA, edit.toA)]);
            cursor = Math.max(cursor, other.toA);
        }
        if (cursor < edit.toA) deletions.push([cursor, edit.toA]);
        for (const [from, to] of deletions.reverse()) {
            const start = map(from, 1), end = map(to, -1);
            if (start < end) transform.delete(start, end);
        }
        if (edit.fromB < edit.toB) {
            const replaced = remoteChanges.find((other) => other.fromA <= edit.fromA && other.toA > edit.fromA);
            const position = replaced ? transform.mapping.map(replaced.toB, 1) : map(edit.fromA, 1);
            transform.replaceRange(position, position, edited.slice(edit.fromB, edit.toB));
        }
    }
    // Formatting changes on surviving baseline characters are independent of
    // text insertions. Apply only locally changed mark types, retaining remote
    // formatting of other types and all formatting on remote insertions.
    base.descendants((node, position) => {
        if (!node.isText) {
            const next = edited.nodeAt(localMap.map(position, 1));
            const target = transform.doc.nodeAt(map(position, 1));
            if (!next || !target || next.type !== node.type || target.type !== node.type) return;
            const attrs = { ...target.attrs };
            for (const key of Object.keys(next.attrs)) if (JSON.stringify(node.attrs[key]) !== JSON.stringify(next.attrs[key])) attrs[key] = next.attrs[key];
            if (JSON.stringify(attrs) !== JSON.stringify(target.attrs)) transform.setNodeMarkup(map(position, 1), undefined, attrs);
            return;
        }
        for (let offset = 0; offset < node.nodeSize; offset++) {
            const from = position + offset;
            if (localChanges.some((edit) => from >= edit.fromA && from < edit.toA) || remoteChanges.some((edit) => from >= edit.fromA && from < edit.toA)) continue;
            const localMarks = edited.resolve(localMap.map(from, 1)).nodeAfter?.marks || [];
            for (const type of new Set([...node.marks, ...localMarks].map((mark) => mark.type))) {
                const old = node.marks.find((mark) => mark.type === type), next = localMarks.find((mark) => mark.type === type);
                if (old && next && old.eq(next) || !old && !next) continue;
                const start = map(from, 1), end = map(from + 1, -1);
                if (start >= end) continue;
                transform.removeMark(start, end, type);
                if (next) transform.addMark(start, end, next);
            }
        }
    });
    transform.doc.check();
    return { richText: transform.doc.toJSON() as Record<string, unknown>, content: transform.doc.textBetween(0, transform.doc.content.size, "\n").trimEnd() };
}
