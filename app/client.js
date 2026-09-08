// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {modelUrl} from './models.js';
import {audioArguments, transcriptFromMessage} from './protocol.js';

export class TranscriptionClient {
    constructor({onText, onState}) {
        this.onText = onText;
        this.onState = onState;
        this.active = false;
    }

    start(url, input) {
        if (this.active)
            return;
        this.active = true;
        this.stopping = false;
        this.input = input;
        this.cancel = new Gio.Cancellable();
        this.session = new Soup.Session({timeout: 20});
        this.onState('Připojuji se…', true);
        const cancel = this.cancel;
        try {
            url = modelUrl(url, input.modelId, input.language);
            const uri = GLib.Uri.parse(url, GLib.UriFlags.NONE);
            if (!['ws', 'wss'].includes(uri.get_scheme()) || !uri.get_host())
                throw new Error('Adresa serveru musí začínat ws:// nebo wss://.');
            const message = Soup.Message.new('GET', url);
            this.session.websocket_connect_async(message, null, null,
                GLib.PRIORITY_DEFAULT, cancel, (session, result) => {
                    try {
                        const socket = session.websocket_connect_finish(result);
                        if (cancel.is_cancelled()) {
                            socket.close(Soup.WebsocketCloseCode.NORMAL, 'Cancelled');
                            return;
                        }
                        this.socket = socket;
                        socket.set_keepalive_interval(15);
                        socket.connect('message', (_socket, type, bytes) => {
                            if (cancel.is_cancelled() || type !== Soup.WebsocketDataType.TEXT)
                                return;
                            try {
                                this._message(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                            } catch (error) {
                                this._fail(error);
                            }
                        });
                        socket.connect('closed', () => {
                            if (!cancel.is_cancelled())
                                this._fail(new Error('Server předčasně ukončil spojení.'));
                        });
                        socket.connect('error', (_socket, error) => {
                            if (!cancel.is_cancelled())
                                this._fail(error);
                        });
                        this._timeout(20, 'Server neposlal konfiguraci audia.');
                    } catch (error) {
                        if (!cancel.is_cancelled())
                            this._fail(error);
                    }
                });
        } catch (error) {
            this._fail(error);
        }
    }

    _message(message) {
        if (message.type === 'error' || message.status === 'error')
            throw new Error(message.error || message.message || 'Chyba přepisu na serveru.');
        if (message.type === 'loading') {
            this.onState('Načítám vybraný model…', true);
            this._timeout(120, 'Načtení modelu překročilo 120 sekund.');
        } else if (message.type === 'config') {
            if (this.process || this.stopping)
                return;
            if (message.useAudioWorklet !== true)
                throw new Error('Server neposlal podporovanou konfiguraci audia.');
            this._clearTimeout();
            this.batchMode = message.mode === 'batch';
            this._capture();
        } else if (message.type === 'ready_to_stop') {
            this.close();
            this.onState('Přepis dokončen.', false);
        } else {
            const text = transcriptFromMessage(message);
            if (text !== null)
                this.onText(text);
        }
    }

    _capture() {
        const process = Gio.Subprocess.new(audioArguments(this.input),
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        this.process = process;
        this.onState((this.input.applicationSerial ? `Poslouchám aplikaci: ${this.input.applicationLabel}…` :
            this.input.file ? 'Přepisuji soubor…' : 'Poslouchám mikrofon…') +
            (this.batchMode ? ' Přepis po úryvcích do 5 s + čas zpracování.' : ''), true);
        const cancel = this.cancel;
        const stderr = new Gio.DataInputStream({base_stream: process.get_stderr_pipe()});
        let errorText = '';
        const readError = () => stderr.read_line_async(GLib.PRIORITY_DEFAULT, cancel, (stream, result) => {
            try {
                const [line] = stream.read_line_finish_utf8(result);
                if (line !== null) {
                    errorText = `${errorText}\n${line}`.slice(-2000);
                    readError();
                }
            } catch (_) { /* Cancelled during cleanup. */ }
        });
        readError();
        const output = process.get_stdout_pipe();
        let carry = new Uint8Array(0);
        const read = () => output.read_bytes_async(3200, GLib.PRIORITY_DEFAULT, cancel, (stream, result) => {
            try {
                const bytes = stream.read_bytes_finish(result);
                if (cancel.is_cancelled())
                    return;
                if (bytes.get_size()) {
                    // Pipe reads can split a 16-bit sample across two callbacks.
                    const data = bytes.get_data();
                    const joined = new Uint8Array(carry.length + data.length);
                    joined.set(carry);
                    joined.set(data, carry.length);
                    const length = joined.length - joined.length % 2;
                    carry = joined.slice(length);
                    if (length)
                        this.socket.send_message(Soup.WebsocketDataType.BINARY,
                            new GLib.Bytes(joined.slice(0, length)));
                    read();
                } else {
                    process.wait_async(cancel, (child, waitResult) => {
                        try {
                            child.wait_finish(waitResult);
                            if (cancel.is_cancelled())
                                return;
                            this.process = null;
                            if (!this.stopping && !child.get_successful())
                                throw new Error(this.input.applicationSerial ?
                                    'Zvukový stream aplikace skončil nebo jej nelze číst. Spusťte v aplikaci zvuk a vyberte její aktuální stream.' :
                                    `Nelze číst audio. ${errorText.trim() || 'Zkontrolujte soubor, mikrofon a FFmpeg.'}`);
                            this._finishAudio();
                        } catch (error) {
                            if (!cancel.is_cancelled())
                                this._fail(error);
                        }
                    });
                }
            } catch (error) {
                if (!cancel.is_cancelled())
                    this._fail(error);
            }
        });
        read();
    }

    stop() {
        if (!this.active || this.stopping)
            return;
        if (!this.process) {
            this.close();
            this.onState('Zastaveno.', false);
            return;
        }
        this.stopping = true;
        this.onState('Dokončuji přepis…', true);
        this._timeout(120, 'Vypršel čas pro dokončení přepisu. Dosavadní text zůstává v okně.');
        // Let FFmpeg flush its last samples before sending the empty EOF frame.
        this.process.send_signal(2);
    }

    _finishAudio() {
        this.stopping = true;
        this.socket.send_message(Soup.WebsocketDataType.BINARY, new GLib.Bytes(new Uint8Array(0)));
        this.onState('Dokončuji přepis…', true);
        this._timeout(120, 'Server nedokončil přepis do 120 sekund. Dosavadní text zůstává v okně.');
    }

    _timeout(seconds, message) {
        this._clearTimeout();
        this.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this.timer = 0;
            this._fail(new Error(message));
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearTimeout() {
        if (this.timer)
            GLib.source_remove(this.timer);
        this.timer = 0;
    }

    _fail(error) {
        if (!this.active)
            return;
        this.close();
        this.onState(`Chyba: ${error.message}`, false);
    }

    close() {
        this.active = false;
        this._clearTimeout();
        this.cancel?.cancel();
        if (this.process) {
            this.process.force_exit();
            this.process.wait_async(null, (child, result) => {
                try { child.wait_finish(result); } catch (_) { /* Already reaped. */ }
            });
        }
        this.process = null;
        if (this.socket?.get_state() === Soup.WebsocketState.OPEN)
            this.socket.close(Soup.WebsocketCloseCode.NORMAL, 'Client closed');
        this.socket = null;
        this.session?.abort();
        this.session = null;
    }
}
