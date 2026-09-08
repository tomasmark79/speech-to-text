// SPDX-License-Identifier: GPL-3.0-or-later
// Keep the unchanged prefix in GTK's buffer so streaming updates do not reset
// the viewport, selection or wrapping of the entire transcript.
export class Transcript {
    constructor(view, scroll) {
        this.buffer = view.buffer;
        this.adjustment = scroll.get_vadjustment();
        this.text = '';
        this.follow = true;
        this.updating = false;
        this.adjustment.connect('value-changed', () => {
            if (!this.updating)
                this.follow = this.adjustment.value >= this.bottom() - 40;
        });
        // GTK recomputes the scroll range during layout, after the text edit.
        this.adjustment.connect('changed', () => {
            if (this.follow)
                this.adjustment.value = this.bottom();
        });
    }

    bottom() {
        return Math.max(this.adjustment.lower,
            this.adjustment.upper - this.adjustment.page_size);
    }

    update(text) {
        if (text === this.text)
            return;
        let offset = 0;
        let index = 0;
        // GtkTextIter offsets count Unicode characters, not UTF-16 code units.
        for (const character of this.text) {
            if (!text.startsWith(character, index))
                break;
            index += character.length;
            offset++;
        }
        this.updating = true;
        this.buffer.delete(this.buffer.get_iter_at_offset(offset), this.buffer.get_end_iter());
        this.buffer.insert(this.buffer.get_end_iter(), text.slice(index), -1);
        this.text = text;
        this.updating = false;
    }

    reset() {
        this.update('');
        this.follow = true;
        this.adjustment.value = this.bottom();
    }
}
