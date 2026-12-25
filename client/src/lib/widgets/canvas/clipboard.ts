// What was copied last in this window. It is kept outside the editor's state, so that it lasts from one
// monitor, layout or open widget to another.
import type { Copied } from './editorOps';

let copied: Copied | null = null;
export const readCopied = (): Copied | null => copied;
export const keepCopied = (next: Copied | null): void => {
	copied = next;
};
