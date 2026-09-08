// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

// Deterministic boundaries keep completed phrases cached as a snapshot grows.
export function translationChunks(text) {
    const chunks = [];
    let words = [];
    for (const word of text.trim().split(/\s+/).filter(Boolean)) {
        words.push(word);
        if (words.length >= 20 || /[.!?]["')\]]*$/.test(word)) {
            chunks.push(words.join(' '));
            words = [];
        }
    }
    if (words.length) chunks.push(words.join(' '));
    return chunks;
}

export class LiveTranslation {
    constructor({onText, onStatus, url = 'http://127.0.0.1:5000/translate'}) {
        this.onText = onText;
        this.onStatus = onStatus;
        this.url = url;
        this.generation = 0;
        this.reset();
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._pump();
            return GLib.SOURCE_CONTINUE;
        });
    }

    reset() {
        this.generation++;
        this.cancel?.cancel();
        this.session?.abort();
        this.cancel = new Gio.Cancellable();
        this.session = new Soup.Session({timeout: 15});
        this.cache = new Map();
        this.chunks = [];
        this.display = '';
        this.busy = false;
        this.final = false;
        this.changed = 0;
        this.attempted = 0;
        this.retryAt = 0;
        this.onText('');
        this.onStatus('Překlad EN → CS je připraven.');
    }

    update(text) {
        const chunks = translationChunks(text);
        if (JSON.stringify(chunks) === JSON.stringify(this.chunks)) return;
        this.chunks = chunks;
        this.changed = GLib.get_monotonic_time() / 1000;
    }

    finish() { this.final = true; this._pump(); }

    _pump() {
        if (this.closed || this.busy) return;
        const now = GLib.get_monotonic_time() / 1000;
        if (now < this.retryAt) return;
        const index = this.chunks.findIndex(chunk => !this.cache.has(chunk));
        if (index < 0) {
            this._render();
            if (this.chunks.length) this.onStatus(this.final ? 'Překlad dokončen.' : 'Překlad EN → CS');
            return;
        }
        // Let the changing tail settle, but keep translating during continuous speech.
        if (index === this.chunks.length - 1 && !this.final &&
            now - this.changed < 800 && now - this.attempted < 3000) return;
        const source = this.chunks[index];
        const generation = this.generation;
        this.busy = true;
        this.attempted = now;
        this.onStatus('Překládám do češtiny…');
        const message = Soup.Message.new('POST', this.url);
        message.set_request_body_from_bytes('application/json', new GLib.Bytes(
            new TextEncoder().encode(JSON.stringify({q: source, source: 'en', target: 'cs', format: 'text'}))));
        this.session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this.cancel, (session, result) => {
            try {
                const bytes = session.send_and_read_finish(result);
                if (generation !== this.generation || this.closed) return;
                if (message.status_code !== 200) throw new Error(`HTTP ${message.status_code}`);
                const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                if (typeof data.translatedText !== 'string') throw new Error('Neplatná odpověď překladače');
                this.cache.set(source, data.translatedText);
                if (this.cache.size > this.chunks.length + 256) {
                    const current = new Set(this.chunks);
                    for (const key of this.cache.keys()) {
                        if (!current.has(key)) this.cache.delete(key);
                    }
                }
                this._render();
            } catch (error) {
                if (generation !== this.generation || this.closed) return;
                this.retryAt = GLib.get_monotonic_time() / 1000 + 3000;
                this.onStatus(`Místní LibreTranslate není dostupný (${error.message}). Zkusím to znovu…`);
            } finally {
                if (generation === this.generation && !this.closed) this.busy = false;
            }
        });
    }

    _render() {
        const translated = [];
        for (const chunk of this.chunks) {
            if (!this.cache.has(chunk)) break;
            translated.push(this.cache.get(chunk));
        }
        // Publish completed phrases even if the live tail keeps changing. Keep
        // the previous tail visible until its replacement is ready, without flicker.
        const text = translated.join(' ');
        if (translated.length === this.chunks.length ||
            (text && !this.display.startsWith(text))) {
            this.display = text;
            this.onText(text);
        }
    }

    close() {
        this.closed = true;
        this.generation++;
        if (this.timer) GLib.source_remove(this.timer);
        this.timer = 0;
        this.cancel.cancel();
        this.session.abort();
    }
}
