export function contentType(path) {
    const types = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
        mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', wav: 'audio/wav' };
    return types[path.split('.').at(-1)] ?? 'application/octet-stream';
}
