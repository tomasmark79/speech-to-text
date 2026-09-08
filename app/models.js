// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

export function modelUrl(url, modelId, language) {
    if (!modelId && !language) return url;
    const uri = GLib.Uri.parse(url, GLib.UriFlags.ENCODED);
    const query = (uri.get_query() || '').split('&').filter(x => x && !['model', 'language'].includes(x.split('=')[0]));
    if (modelId) query.push(`model=${encodeURIComponent(modelId)}`);
    if (language) query.push(`language=${encodeURIComponent(language)}`);
    return GLib.Uri.join(GLib.UriFlags.ENCODED, uri.get_scheme(), uri.get_userinfo(),
        uri.get_host(), uri.get_port(), uri.get_path(), query.join('&'), null);
}

export function modelLanguages(model) {
    const codes = model?.languages ?? (model?.language ? [model.language] : []);
    return [...new Set(codes.filter(code => typeof code === 'string' && code))];
}

export function loadModels(url, cancel) {
    return new Promise((resolve, reject) => {
        const session = new Soup.Session({timeout: 5});
        try {
            const uri = GLib.Uri.parse(url, GLib.UriFlags.ENCODED);
            if (!['ws', 'wss'].includes(uri.get_scheme())) throw new Error('Neplatná adresa serveru');
            const endpoint = GLib.Uri.join(GLib.UriFlags.NONE, uri.get_scheme() === 'wss' ? 'https' : 'http',
                null, uri.get_host(), uri.get_port(), '/models', null, null);
            const message = Soup.Message.new('GET', endpoint);
            session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancel, (source, result) => {
                try {
                    const bytes = source.send_and_read_finish(result);
                    if (message.status_code !== 200) throw new Error(`HTTP ${message.status_code}`);
                    const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                    if (!Array.isArray(data.models) || !data.models.every(m =>
                        typeof m.id === 'string' && typeof m.name === 'string' &&
                        (m.languages === undefined || (Array.isArray(m.languages) &&
                            m.languages.every(code => typeof code === 'string' && code.length > 0))))) throw new Error('Neplatný seznam modelů');
                    resolve(data);
                } catch (error) { reject(error); }
                finally { session.abort(); }
            });
        } catch (error) { session.abort(); reject(error); }
    });
}
