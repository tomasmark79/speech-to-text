// SPDX-License-Identifier: GPL-3.0-or-later
export const SUBTITLE_APP = 'name.digitalspace.SpeechToText';
export const SUBTITLE_PATH = '/name/digitalspace/SpeechToText/Subtitles';
export const SUBTITLE_INTERFACE = 'name.digitalspace.SpeechToText.Subtitles';

const LINE_LENGTH = 38;
const normalize = text => text.replace(/\s+/gu, ' ').trim();

// Stable word wrapping: adding words never rebalances the first line.
function lineEnd(text, start) {
    const remaining = Array.from(text.slice(start));
    if (remaining.length <= LINE_LENGTH) return text.length;
    const head = remaining.slice(0, LINE_LENGTH + 1).join('');
    const space = head.lastIndexOf(' ');
    return start + (space > 0 ? space : remaining.slice(0, LINE_LENGTH).join('').length);
}

export function nextSubtitle(text, start = 0) {
    while (text[start] === ' ') start++;
    const first = lineEnd(text, start);
    const secondStart = first + (text[first] === ' ' ? 1 : 0);
    let end = lineEnd(text, secondStart);
    // Prefer a complete sentence over filling both lines.
    const sentence = /[.!?…]+[”"’')\]]*(?=\s|$)/u.exec(text.slice(start, end));
    if (sentence) end = start + sentence.index + sentence[0].length;
    const content = text.slice(start, end).trim();
    const split = lineEnd(content, 0);
    const lines = split < content.length ?
        [content.slice(0, split), content.slice(split).trimStart()] : [content];
    return {text: lines.join('\n'), start, end,
        complete: end < text.length || Boolean(sentence)};
}

// Uses monotonic milliseconds supplied by the caller, also allowing deterministic tests.
export class SubtitlePlayer {
    constructor() { this.reset(); }

    reset() {
        this.source = '';
        this.snapshot = '';
        this.text = '';
        this.start = this.cursor = 0;
        this.changedAt = this.pendingAt = this.shownAt = 0;
        this.hold = 0;
        this.correcting = false;
    }

    seekLatest(snapshot, now) {
        this.reset();
        this.update(snapshot, now);
        let cursor = 0;
        while (this.source.slice(cursor).trim()) {
            const cue = nextSubtitle(this.source, cursor);
            this.start = this.cursor = cue.start;
            cursor = cue.end;
        }
    }

    update(snapshot, now) {
        if (snapshot === this.snapshot) return;
        this.snapshot = snapshot;
        const source = normalize(snapshot);
        if (source === this.source) return;
        if (!source) { this.reset(); return; }
        let prefix = 0;
        while (prefix < Math.min(source.length, this.source.length) &&
            source[prefix] === this.source[prefix]) prefix++;
        const extendsWord = this.cursor > 0 && prefix === this.cursor && this.cursor === this.source.length &&
            source.length > this.cursor && source[this.cursor] !== ' ';
        if (prefix < this.cursor || extendsWord) {
            const current = this.source.slice(this.start, this.cursor);
            const anchor = prefix < this.start && current ? source.indexOf(current, prefix) : -1;
            let suffix = 0;
            while (suffix < Math.min(source.length, this.source.length) - prefix &&
                source[source.length - suffix - 1] === this.source[this.source.length - suffix - 1]) suffix++;
            const oldEnd = this.source.length - suffix;
            if (anchor >= 0) {
                // ASR can fix history and append new speech in the same snapshot.
                this.cursor += anchor - this.start;
                this.start = anchor;
            } else if (oldEnd <= this.start) {
                // Corrections in already read history must not replay it.
                const delta = source.length - this.source.length;
                this.start += delta;
                this.cursor += delta;
            } else {
                this.cursor = Math.min(this.start, source.length);
                if (!this.correcting) this.pendingAt = now;
                this.correcting = true;
            }
        }
        if (!this.source.slice(this.cursor).trim()) this.pendingAt = now;
        this.source = source;
        this.changedAt = now;
    }

    tick(now, speed = 1) {
        const pending = this.source.slice(this.cursor).trim();
        if (!pending) return this.text;
        // Apply the ratio to the current cue as well, without resetting the queue.
        if (!this.correcting && this.text && now - this.shownAt < this.hold / speed) return this.text;
        const cue = nextSubtitle(this.source, this.cursor);
        // Let unfinished speech settle, but don't wait indefinitely during streaming.
        const settle = cue.complete ? 300 : 600;
        if (now - this.changedAt < settle && now - this.pendingAt < 1400) return this.text;
        this.start = cue.start;
        this.cursor = cue.end;
        this.text = cue.text;
        this.shownAt = now;
        this.hold = Math.max(1800, Math.min(5000, Array.from(cue.text).length * 55 + 500));
        this.pendingAt = now;
        this.correcting = false;
        return this.text;
    }
}

export function parseHexColor(color, fallback = '#000000') {
    const match = /^#([0-9a-f]{6})$/i.exec((color || '').trim());
    const hex = match ? match[1] : fallback.replace('#', '');
    return {
        hex: `#${hex.toLowerCase()}`,
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
    };
}

export function subtitleStyle({
    fontSize,
    textColor = '#ffffff',
    backgroundColor = '#000000',
    backgroundOpacity = 0,
    padding = 8,
    borderRadius = 10,
    extraVertical = 0,
}) {
    const text = parseHexColor(textColor, '#ffffff');
    const bg = parseHexColor(backgroundColor, '#000000');
    const opacity = Math.max(0, Math.min(100, Math.round(backgroundOpacity)));
    const pad = Math.max(4, Math.min(40, Math.round(padding)));
    const radius = Math.max(0, Math.min(32, Math.round(borderRadius)));
    const vPad = pad + Math.max(0, Math.round(extraVertical));
    const background = opacity > 0
        ? `background-color: rgba(${bg.r}, ${bg.g}, ${bg.b}, ${(opacity / 100).toFixed(2)}); border-radius: ${radius}px;`
        : 'background-color: transparent; border-radius: 0px;';
    return `font-size: ${fontSize}px; font-weight: bold; color: ${text.hex}; ` +
        `text-shadow: 0px 2px 3px black; text-align: center; ${background} ` +
        `padding: ${vPad}px ${pad}px;`;
}

export function subtitleBoxWidth(renderedWidth, maxWidth, monitorWidth) {
    const limit = Math.min(maxWidth, monitorWidth * 0.95);
    return Math.min(limit, Math.max(1, Math.ceil(renderedWidth) + 4));
}

export function subtitlePositionForDrag({x, y, dragX, dragY, boxWidth, boxHeight, maxWidth, monitors}) {
    const index = monitors.findIndex(m => x >= m.x && x < m.x + m.width &&
        y >= m.y && y < m.y + m.height);
    if (index < 0) return null;
    const m = monitors[index];
    const targetWidth = Math.min(boxWidth, Math.min(maxWidth, m.width * 0.95));
    const clamp = value => Math.max(0, Math.min(1, value));
    const offsetX = Math.max(0, Math.min(targetWidth, dragX));
    const offsetY = Math.max(0, Math.min(boxHeight, dragY));
    return [
        index,
        clamp((x - offsetX - m.x) / Math.max(1, m.width - targetWidth)),
        clamp((y - offsetY - m.y) / Math.max(1, m.height - boxHeight)),
    ];
}
