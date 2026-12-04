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

export const DEFAULT_TRANSLATION_API_URL = 'http://127.0.0.1:5001';

export function normalizeTranslationApiUrl(value) {
    const input = (value || '').trim();
    const message = 'Zadejte platnou HTTP nebo HTTPS adresu překladového API.';
    if (!input || /\s/.test(input))
        throw new Error(message);
    let uri;
    try {
        uri = GLib.Uri.parse(input, GLib.UriFlags.ENCODED);
    } catch (error) {
        throw new Error(message, {cause: error});
    }
    if (!['http', 'https'].includes(uri.get_scheme()) || !uri.get_host() ||
        uri.get_userinfo() !== null || uri.get_query() !== null || uri.get_fragment() !== null)
        throw new Error(message);
    return uri.to_string().replace(/\/translate\/?$/, '').replace(/\/+$/, '');
}

export class LiveTranslation {
    constructor({
        onText,
        onStatus,
        url = DEFAULT_TRANSLATION_API_URL,
        source = 'auto',
        target = 'cs',
        model = null,
    }) {
        this.onText = onText;
        this.onStatus = onStatus;
        this.baseUrl = normalizeTranslationApiUrl(url);
        this.url = `${this.baseUrl}/translate`;
        this.source = source;
        this.target = target;
        this.model = model;
        this.generation = 0;
        this.pollTimer = 0;
        this.jobId = null;
        this.reset();
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._pump();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _cancelJob(jobId) {
        if (!jobId) return;
        const message = Soup.Message.new('DELETE', `${this.baseUrl}/translations/${encodeURIComponent(jobId)}`);
        const session = new Soup.Session({timeout: 5});
        session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (s, result) => {
            try { s.send_and_read_finish(result); } catch {}
        });
    }

    _clearPoll() {
        if (this.pollTimer) {
            GLib.source_remove(this.pollTimer);
            this.pollTimer = 0;
        }
    }

    reset() {
        this.generation++;
        this._clearPoll();
        const pendingJob = this.jobId;
        this.jobId = null;
        this.cancel?.cancel();
        this.session?.abort();
        this._cancelJob(pendingJob);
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
        this.onStatus('Překlad do češtiny je připraven.');
    }

    update(text) {
        const chunks = translationChunks(text);
        if (JSON.stringify(chunks) === JSON.stringify(this.chunks)) return;
        this.chunks = chunks;
        this.changed = GLib.get_monotonic_time() / 1000;
    }

    finish() { this.final = true; this._pump(); }

    _storeTranslation(source, translatedText) {
        this.cache.set(source, translatedText);
        if (this.cache.size > this.chunks.length + 256) {
            const current = new Set(this.chunks);
            for (const key of this.cache.keys()) {
                if (!current.has(key)) this.cache.delete(key);
            }
        }
        this._render();
    }

    _fail(error) {
        this.jobId = null;
        this._clearPoll();
        this.busy = false;
        this.retryAt = GLib.get_monotonic_time() / 1000 + 3000;
        this.onStatus(`Místní překladač není dostupný (${error.message}). Zkusím to znovu…`);
    }

    _pollJob(source, jobId, generation) {
        if (generation !== this.generation || this.closed) return;
        const message = Soup.Message.new('GET', `${this.baseUrl}/translations/${encodeURIComponent(jobId)}`);
        this.session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this.cancel, (session, result) => {
            try {
                const bytes = session.send_and_read_finish(result);
                if (generation !== this.generation || this.closed) return;
                if (message.status_code !== 200) throw new Error(`HTTP ${message.status_code}`);
                const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                if (data.status === 'done') {
                    if (typeof data.translatedText !== 'string') throw new Error('Neplatná odpověď překladače');
                    this.jobId = null;
                    this.busy = false;
                    this._storeTranslation(source, data.translatedText);
                    return;
                }
                if (data.status === 'pending') {
                    this._clearPoll();
                    this.pollTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
                        this.pollTimer = 0;
                        this._pollJob(source, jobId, generation);
                        return GLib.SOURCE_REMOVE;
                    });
                    return;
                }
                if (data.status === 'failed') throw new Error(data.error || 'Překlad selhal');
                throw new Error('Překlad byl zrušen');
            } catch (error) {
                if (generation !== this.generation || this.closed) return;
                this._fail(error);
            }
        });
    }

    _pump() {
        if (this.closed || this.busy) return;
        const now = GLib.get_monotonic_time() / 1000;
        if (now < this.retryAt) return;
        const index = this.chunks.findIndex(chunk => !this.cache.has(chunk));
        if (index < 0) {
            this._render();
            if (this.chunks.length) this.onStatus(this.final ? 'Překlad dokončen.' : 'Překlad do češtiny');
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
        const payload = {q: source, source: this.source, target: this.target};
        if (this.model) payload.model = this.model;
        message.set_request_body_from_bytes('application/json', new GLib.Bytes(
            new TextEncoder().encode(JSON.stringify(payload))));
        this.session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this.cancel, (session, result) => {
            try {
                const bytes = session.send_and_read_finish(result);
                if (generation !== this.generation || this.closed) return;
                if (message.status_code !== 200 && message.status_code !== 202)
                    throw new Error(`HTTP ${message.status_code}`);
                const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                if (typeof data.translatedText === 'string') {
                    this.busy = false;
                    this._storeTranslation(source, data.translatedText);
                    return;
                }
                if (typeof data.jobId === 'string') {
                    this.jobId = data.jobId;
                    this._pollJob(source, data.jobId, generation);
                    return;
                }
                throw new Error('Neplatná odpověď překladače');
            } catch (error) {
                if (generation !== this.generation || this.closed) return;
                this._fail(error);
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
        this._clearPoll();
        const pendingJob = this.jobId;
        this.jobId = null;
        if (this.timer) GLib.source_remove(this.timer);
        this.timer = 0;
        this.cancel.cancel();
        this.session.abort();
        this._cancelJob(pendingJob);
    }
}
