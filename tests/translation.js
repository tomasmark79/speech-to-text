// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {
    DEFAULT_TRANSLATION_API_URL,
    LiveTranslation,
    normalizeTranslationApiUrl,
    translationChunks,
} from '../app/translation.js';
const assert = (value, message) => { if (!value) throw new Error(message); };
const pause = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve(); return GLib.SOURCE_REMOVE;
}));
async function until(predicate) {
    for (let i = 0; i < 80; i++) { if (predicate()) return; await pause(100); }
    throw new Error('Timed out');
}
assert(translationChunks('Hello. Welcome back!').length === 2, 'Sentence boundaries');
assert(translationChunks('word '.repeat(45)).length === 3, 'Bound long speech');
assert(normalizeTranslationApiUrl('http://127.0.0.1:5001/') === DEFAULT_TRANSLATION_API_URL, 'Strip trailing slash');
assert(normalizeTranslationApiUrl('http://127.0.0.1:5001/translate') === DEFAULT_TRANSLATION_API_URL, 'Normalize legacy /translate path');
let rejected = false;
try { normalizeTranslationApiUrl('ftp://127.0.0.1:5001'); } catch { rejected = true; }
assert(rejected, 'Reject non-HTTP translation API URLs');
const requests = [];
const models = [];
const cancelled = [];
const jobs = new Map();
let nextJob = 1;
let fail = false;
let holdJob = false;
const server = new Soup.Server();
server.add_handler('/translate', (_server, message) => {
    const body = JSON.parse(new TextDecoder().decode(message.get_request_body().flatten().get_data()));
    assert(body.source === 'auto' && body.target === 'cs', 'Translation direction');
    requests.push(body.q);
    models.push(body.model);
    if (fail) {
        message.set_status(503, null);
        message.set_response('application/json', Soup.MemoryUse.COPY, JSON.stringify({error: 'Unavailable'}));
        return;
    }
    const id = `job-${nextJob++}`;
    jobs.set(id, {q: body.q, polls: 0, hold: holdJob});
    message.set_status(202, null);
    message.set_response('application/json', Soup.MemoryUse.COPY,
        JSON.stringify({jobId: id, status: 'pending', model: body.model}));
});
server.add_handler('/translations', (_server, message, path) => {
    const id = path.split('/').pop();
    const job = jobs.get(id);
    if (!job) {
        message.set_status(404, null);
        message.set_response('application/json', Soup.MemoryUse.COPY, JSON.stringify({error: 'Not found'}));
        return;
    }
    if (message.get_method() === 'DELETE') {
        cancelled.push(id);
        jobs.delete(id);
        message.set_status(200, null);
        message.set_response('application/json', Soup.MemoryUse.COPY, JSON.stringify({status: 'cancelled'}));
        return;
    }
    job.polls++;
    if (job.hold || job.polls === 1) {
        message.set_status(200, null);
        message.set_response('application/json', Soup.MemoryUse.COPY,
            JSON.stringify({status: 'pending', state: 'running', partialText: ''}));
        return;
    }
    message.set_status(200, null);
    message.set_response('application/json', Soup.MemoryUse.COPY,
        JSON.stringify({status: 'done', translatedText: `CS:${job.q}`, model: 'translategemma:4b'}));
});
server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
const url = `http://127.0.0.1:${server.get_uris()[0].get_port()}`;
let text = '', status = '';
const translator = new LiveTranslation({url, onText: value => { text = value; }, onStatus: value => { status = value; }});
try {
    translator.update('Hello.'); translator.finish();
    await until(() => text === 'CS:Hello.');
    assert(models[0] === undefined, 'Use server default model when no explicit model override is set');
    translator.update('Hello. Welcome back!');
    await until(() => text.includes('CS:Welcome back!'));
    assert(requests.filter(x => x === 'Hello.').length === 1, 'Do not retranslate unchanged history');
    translator.update('Hello. Welcome everyone!');
    await until(() => text.includes('CS:Welcome everyone!'));
    assert(!text.includes('Welcome back'), 'Replace corrected tail without duplication');
    fail = true;
    translator.update('Hello. New sentence.');
    await until(() => status.includes('není dostupný'));
    fail = false;
    await until(() => text.includes('CS:New sentence.'));
    holdJob = true;
    translator.update('Hello. Pending job.');
    await until(() => requests.includes('Pending job.') && translator.jobId !== null);
    translator.reset();
    await until(() => cancelled.length === 1);
    holdJob = false;
    translator.update('New session.'); translator.finish();
    await until(() => text === 'CS:New session.');
    translator.close();
    const count = requests.length;
    translator.update('Disabled.');
    await pause(600);
    assert(requests.length === count, 'Disabled translation must not send requests');
    print('PASS: translation API async polling, model, cache, corrections, retry, cancel, reset and disabled state');
} finally { translator.close(); server.disconnect(); }
