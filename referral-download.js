
function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) {
        c ^= b;
        for (let k = 0; k < 8; k++)
            c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function personalize(buffer, code) {
    if (!/^[A-Z0-9_-]{3,40}$/.test(code))
        throw Error('Invalid referral');

    const a = new Uint8Array(buffer);
    const v = new DataView(buffer);
    const u = p => v.getUint32(p, true);
    const h = p => v.getUint16(p, true);

    let end = a.length - 22;

    if (u(end) !== 0x06054b50)
        throw Error('Invalid package');

    let p = u(end + 16);

    for (let i = 0; i < h(end + 10); i++) {
        if (u(p) !== 0x02014b50)
            throw Error('Invalid directory');

        let n = h(p + 28);
        let name = new TextDecoder().decode(
            a.subarray(p + 46, p + 46 + n)
        );

        if (name === 'referral.txt') {
            let l = u(p + 42);
            let start = l + 30 + h(l + 26) + h(l + 28);

            if (
                u(l) !== 0x04034b50 ||
                h(l + 8) !== 0 ||
                u(p + 24) !== 40
            ) throw Error('Invalid referral slot');

            let b = new TextEncoder().encode(
                code.padEnd(40, '~')
            );

            a.set(b, start);

            let c = crc32(b);

            v.setUint32(l + 14, c, true);
            v.setUint32(p + 16, c, true);

            return buffer;
        }

        p += 46 + n + h(p + 30) + h(p + 32);
    }

    throw Error('Missing referral slot');
}

if (typeof module !== 'undefined')
    module.exports = { personalize };

if (typeof document !== 'undefined') {

    const code = (
        new URLSearchParams(location.search).get('ref') || ''
    ).toUpperCase();

    const a = document.querySelector('#download');
    const s = document.querySelector('#status');

    if (code) {

        a.removeAttribute('href');
        a.setAttribute('aria-disabled', 'true');

        const validate = async () => {

            if (!/^[A-Z0-9_-]{3,40}$/.test(code))
                throw Error('Invalid referral link.');

            const r = await fetch(
                'https://firestore.googleapis.com/v1/projects/misho-auto-listing-tool/databases/(default)/documents/publicReferrals/' +
                encodeURIComponent(code)
            );

            if (
                !r.ok ||
                (await r.json()).fields?.active?.booleanValue !== true
            ) {
                throw Error('Referral unavailable.');
            }
        };

        validate().then(() => {

            a.removeAttribute('aria-disabled');
            a.href = '#';

            document.querySelector('#ref').textContent =
                'Referral will be applied automatically.';

        }).catch(e => {
            s.textContent = e.message;
        });

        a.addEventListener('click', async e => {

            e.preventDefault();

            if (a.hasAttribute('aria-disabled'))
                return;

            a.setAttribute('aria-disabled', 'true');

            try {

                await validate();

                const config = await window.catalogReady;
                const r = await fetch(config.meeshoUrl);

                if (!r.ok)
                    throw Error('Download failed');

                const url = URL.createObjectURL(
                    new Blob(
                        [personalize(await r.arrayBuffer(), code)],
                        { type: 'application/zip' }
                    )
                );

                const link = document.createElement('a');

                link.href = url;
                link.download = 'Meesho-Auto-Listing.zip';
                link.click();

                setTimeout(
                    () => URL.revokeObjectURL(url),
                    60000
                );

                s.textContent = 'Download started.';

            } catch (e) {

                s.textContent = e.message;

            } finally {

                a.removeAttribute('aria-disabled');

            }
        });
    }
}
