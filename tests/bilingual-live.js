// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import {TranscriptionClient} from '../app/client.js';
import {LiveTranslation} from '../app/translation.js';
let original = '', translated = '', completed = false, error = null;
const translator = new LiveTranslation({onText: text => { translated = text; },
    onStatus: text => { if (text === 'Překlad dokončen.') completed = true; }});
const client = new TranscriptionClient({onText: text => { original = text; translator.update(text); },
    onState: (state, active) => {
        if (!active) {
            if (state === 'Přepis dokončen.') translator.finish();
            else error = state;
        }
    }});
try {
    client.start('ws://127.0.0.1:8123/asr', {file: ARGV[0]});
    for (let i = 0; i < 600 && !completed && !error; i++)
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            resolve(); return GLib.SOURCE_REMOVE;
        }));
    if (error || !completed || !translated.trim() || original === translated)
        throw new Error(error || 'Bilingual live pipeline did not complete');
    print(`EN: ${original}\nCS: ${translated}\nPASS: transcribe.cpp → local LibreTranslate`);
} finally { client.close(); translator.close(); }
