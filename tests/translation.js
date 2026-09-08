// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {LiveTranslation, translationChunks} from '../app/translation.js';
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
const requests = [];
let fail = false;
const server = new Soup.Server();
server.add_handler('/translate', (_server, message) => {
    const body = JSON.parse(new TextDecoder().decode(message.get_request_body().flatten().get_data()));
    assert(body.source === 'en' && body.target === 'cs', 'Translation direction');
    requests.push(body.q);
    message.set_status(fail ? 503 : 200, null);
    message.set_response('application/json', Soup.MemoryUse.COPY,
        JSON.stringify({translatedText: `CS:${body.q}`}));
});
server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
const url = `http://127.0.0.1:${server.get_uris()[0].get_port()}/translate`;
let text = '', status = '';
const translator = new LiveTranslation({url, onText: value => { text = value; }, onStatus: value => { status = value; }});
try {
    translator.update('Hello.'); translator.finish();
    await until(() => text === 'CS:Hello.');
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
    translator.reset();
    translator.update('New session.'); translator.finish();
    await until(() => text === 'CS:New session.');
    translator.close();
    const count = requests.length;
    translator.update('Disabled.');
    await pause(600);
    assert(requests.length === count, 'Disabled translation must not send requests');
    print('PASS: translation cache, corrections, retry, reset and disabled state');
} finally { translator.close(); server.disconnect(); }
