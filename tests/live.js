// SPDX-License-Identifier: GPL-3.0-or-later
// Usage: gjs -m tests/live.js /path/to/speech.wav [ws://127.0.0.1:8123/asr]
import GLib from 'gi://GLib';
import {TranscriptionClient} from '../app/client.js';

const applicationMode = ARGV[0] === '--application';
const input = applicationMode ? {applicationSerial: ARGV[1], applicationLabel: 'Test aplikace'} : {file: ARGV[0]};
let stopTimer;
if (!ARGV[0])
    throw new Error('Zadejte cestu k audio souboru obsahujícímu řeč.');

let text = '';
let updates = 0;
let client;
let timeout;
try {
    await new Promise((resolve, reject) => {
        client = new TranscriptionClient({
            onText: value => {
                if (value === text)
                    return;
                text = value;
                updates++;
                print(`TRANSCRIPT ${JSON.stringify(value)}`);
            },
            onState: (state, active) => {
                print(state);
                if (active)
                    return;
                if (state !== 'Přepis dokončen.')
                    reject(new Error(state));
                else if (!text.trim())
                    reject(new Error('Server dokončil relaci bez rozpoznaného textu.'));
                else if (text.includes('\uFFFD'))
                    reject(new Error('Přepis obsahuje poškozené Unicode znaky.'));
                else
                    resolve();
            },
        });
        timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 180, () => {
            timeout = 0;
            reject(new Error('Test překročil 180 sekund.'));
            return GLib.SOURCE_REMOVE;
        });
        client.start((applicationMode ? ARGV[2] : ARGV[1]) ?? 'ws://127.0.0.1:8123/asr', input);
        if (applicationMode) stopTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 25, () => {
            stopTimer = 0;
            client.stop();
            return GLib.SOURCE_REMOVE;
        });
    });
    print(`PASS: ${updates} aktualizací, konečný přepis: ${text}`);
} finally {
    if (timeout)
        GLib.source_remove(timeout);
    if (stopTimer) GLib.source_remove(stopTimer);
    client?.close();
}
