// SPDX-License-Identifier: GPL-3.0-or-later
// Track the clear boundary through revisions of the server's full snapshot.
export class VisibleTranscript {
    constructor() { this.reset(); }
    reset() { this.words = []; this.boundary = 0; }
    clear() { this.boundary = this.words.length; }
    update(text) {
        const current = text.match(/\S+\s*/gu) ?? [];
        const key = word => word.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        let prefix = 0;
        while (prefix < Math.min(this.words.length, current.length) &&
            key(this.words[prefix]) === key(current[prefix])) prefix++;
        let suffix = 0;
        while (suffix < Math.min(this.words.length, current.length) - prefix &&
            key(this.words[this.words.length - 1 - suffix]) === key(current[current.length - 1 - suffix])) suffix++;
        const oldEnd = this.words.length - suffix;
        const newEnd = current.length - suffix;
        if (this.boundary > prefix) {
            // A rewritten cleared prefix stays hidden. If its boundary lies in
            // the unchanged suffix, shift it by the number of inserted words.
            this.boundary = this.boundary >= oldEnd ?
                this.boundary + newEnd - oldEnd : newEnd;
        }
        this.words = current;
        return current.slice(this.boundary).join('').trimStart();
    }
}
