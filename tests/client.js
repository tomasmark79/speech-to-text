// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {TranscriptionClient} from '../app/client.js';
import {transcriptFromMessage} from '../app/protocol.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

assert(transcriptFromMessage({lines: [{text: 'Ahoj světe 🎤'}]}) === 'Ahoj světe 🎤', 'Unicode snapshot');
assert(transcriptFromMessage({type: 'config'}) === null, 'Ignore control messages');
assert(transcriptFromMessage({lines: []}) === '', 'Empty snapshot clears text');

const [fd, fixture] = GLib.file_open_tmp('speech-to-text-test-XXXXXX.wav');
GLib.close(fd);
const generate = Gio.Subprocess.new(['ffmpeg', '-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-ar', '16000', '-ac', '1', fixture],
Gio.SubprocessFlags.NONE);
generate.wait_check(null);

async function runCase(name, {mode = 'normal', file = fixture} = {}) {
    let client;
    let received = 0;
    let eof = false;
    let current = '';
    let interim = false;
    let serverSocket;
    let serverFailure;
    const server = new Soup.Server();
    server.add_websocket_handler('/asr', null, null, (_server, _message, _path, socket) => {
        serverSocket = socket;
        socket.connect('error', () => {});
        if (mode === 'disconnect') {
            socket.close(Soup.WebsocketCloseCode.GOING_AWAY, 'Test disconnect');
            return;
        }
        socket.send_text(JSON.stringify({type: 'config', useAudioWorklet: true}));
        socket.connect('message', (_socket, type, bytes) => {
            try {
                assert(type === Soup.WebsocketDataType.BINARY, 'Audio must be binary');
                if (!bytes.get_size()) {
                    eof = true;
                    socket.send_text(JSON.stringify({lines: [{text: 'Ahoj světe.'}],
                        buffer_transcription: '', buffer_diarization: ''}));
                    socket.send_text(JSON.stringify({type: 'ready_to_stop'}));
                } else {
                    assert(bytes.get_size() % 2 === 0, 'PCM sample alignment');
                    received += bytes.get_size();
                    socket.send_text(JSON.stringify({lines: [{text: 'Ahoj svě'}]}));
                }
            } catch (error) {
                serverFailure = error;
                client.close();
            }
        });
    });
    server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
    const port = server.get_uris()[0].get_port();
    let timer;
    try {
        await new Promise((resolve, reject) => {
            timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
                timer = 0;
                reject(serverFailure || new Error(`${name}: timeout`));
                return GLib.SOURCE_REMOVE;
            });
            client = new TranscriptionClient({
                onText: text => {
                    current = text;
                    interim ||= text === 'Ahoj svě';
                    if (mode === 'stop' && !client.stopping)
                        client.stop();
                },
                onState: (state, active) => {
                    if (active)
                        return;
                    try {
                        if (mode === 'disconnect' || mode === 'invalid-file' || mode === 'invalid-url') {
                            assert(state.startsWith('Chyba:'), `${name}: expected error, got ${state}`);
                        } else {
                            assert(state === 'Přepis dokončen.', `${name}: ${state}`);
                            assert(received > 0 && eof, 'Audio and EOF delivered');
                            assert(interim && current === 'Ahoj světe.', 'Final snapshot replaces partial');
                        }
                        resolve();
                    } catch (error) { reject(error); }
                },
            });
            client.start(mode === 'invalid-url' ? 'http://localhost/asr' : `ws://127.0.0.1:${port}/asr`, {file});
        });
        print(`PASS ${name}`);
    } finally {
        if (timer)
            GLib.source_remove(timer);
        client?.close();
        if (serverSocket?.get_state() === Soup.WebsocketState.OPEN)
            serverSocket.close(Soup.WebsocketCloseCode.NORMAL, 'Done');
        server.disconnect();
    }
}

try {
    await runCase('PCM audio, interim snapshots, final flush');
    await runCase('Stop flushes PCM and waits for final transcript', {mode: 'stop'});
    await runCase('Server disconnect', {mode: 'disconnect'});
    await runCase('Invalid audio file', {mode: 'invalid-file', file: '/nonexistent/speech-to-text.wav'});
    await runCase('Invalid URL', {mode: 'invalid-url'});
} finally {
    GLib.unlink(fixture);
}
