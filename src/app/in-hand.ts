// Undo while something is still in hand: a point of a river being dragged, an area being drawn
// point by point, a motif on its way to the table. Each part of the editor says how to let go of
// what it holds; Undo asks them first.

/** `undo` lets go of what is in hand; true when that was the step to take back, so nothing more is undone. `redo` puts it back, if it can. */
interface Holder { undo: () => boolean; redo?: () => boolean }
const holders: Holder[] = [];
export const holds = (h: Holder) => { holders.push(h); };
export const undoInHand = () => holders.some((h) => h.undo());
export const redoInHand = () => holders.some((h) => h.redo?.() ?? false);
