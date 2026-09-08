// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';

export function applicationStreams(objects) {
    return objects.filter(node => node.type === 'PipeWire:Interface:Node' &&
        node.info?.props?.['media.class'] === 'Stream/Output/Audio')
        .map(node => {
            const props = node.info.props;
            const serial = String(props['object.serial'] ?? '');
            const name = props['application.name'] || props['application.process.binary'] ||
                props['node.description'] || props['node.name'] || 'Aplikace';
            const media = props['media.name'];
            return {serial, label: `${name}${media && media !== name ? ` — ${media}` : ''} (${serial})`};
        }).filter(node => /^\d+$/.test(node.serial))
        .sort((a, b) => a.label.localeCompare(b.label));
}

export function listApplications(cancel) {
    return new Promise((resolve, reject) => {
        let process;
        try {
            process = Gio.Subprocess.new(['pw-dump'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (error) { reject(error); return; }
        process.communicate_utf8_async(null, cancel, (child, result) => {
            try {
                const [, output, error] = child.communicate_utf8_finish(result);
                if (!child.get_successful())
                    throw new Error(error.trim() || 'PipeWire není dostupný.');
                resolve(applicationStreams(JSON.parse(output)));
            } catch (error) {
                if (cancel.is_cancelled())
                    child.force_exit();
                reject(error);
            }
        });
    });
}
