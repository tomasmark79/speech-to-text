// SPDX-License-Identifier: GPL-3.0-or-later

// /asr messages contain complete snapshots, never append-only deltas.
export function transcriptFromMessage(message) {
    if (!Array.isArray(message.lines))
        return null;
    return message.lines.filter(line => typeof line.text === 'string')
        .map(line => line.text).join('\n');
}

export function audioArguments({file, source = 'default', applicationSerial}) {
    if (applicationSerial !== undefined) {
        if (!/^\d+$/.test(String(applicationSerial)))
            throw new Error('Neplatný zvukový stream aplikace.');
        return ['pw-record', '--target', String(applicationSerial),
            '--raw', '--rate', '16000', '--channels', '1', '--format', 's16',
            '--properties', '{ node.name = speech-to-text-capture node.dont-reconnect = true node.dont-fallback = true }', '-'];
    }
    return ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin',
        ...(file ? ['-re', '-i', file] : ['-f', 'pulse', '-i', source]),
        '-vn', '-ac', '1', '-ar', '16000',
        '-c:a', 'pcm_s16le', '-f', 's16le',
        '-flush_packets', '1', 'pipe:1'];
}
