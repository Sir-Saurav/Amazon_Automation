/**
 * Cleans Amazon image URLs by stripping all modifier tokens and requesting
 * the highest available resolution (_SL1500_).
 *
 * Amazon modifier segments always look like:  ._SL160_  ._AC_SX466_  ._CR0,0,800,800_
 * They start with  ._  and consist solely of uppercase letters, digits, underscores,
 * and commas — they NEVER contain a raw dot.
 *
 * ⚠️  Do NOT put '.' inside the character class.  [A-Z0-9_,.]  with the /i flag
 *     also matches lowercase letters, so it greedily eats '.jpg' and produces a
 *     bare extensionless URL that Amazon rejects with HTTP 400.
 *
 * @param url The Amazon image URL to clean
 * @returns The cleaned highest-resolution (_SL1500_) image URL
 */
export const cleanAmazonImageUrl = (url: string): string => {
    if (!url) return url;
    if (url.startsWith('data:')) return url;

    // Step 1: Strip ALL modifier blocks globally.
    // [A-Z0-9_,] — no dot — so the regex stops at '.' (the extension boundary).
    // Global flag removes every chained modifier in one pass:
    //   41abc._AC_SX466_._SL300_.jpg  →  41abc.jpg
    let highRes = url.replace(/\._[A-Z0-9_,]+/gi, '');

    // Step 2: Belt-and-suspenders — strip any bare underscore-prefixed dimension
    // tokens that may survive Step 1 (edge-case URLs without the leading dot).
    highRes = highRes.replace(/_(SX|SY|CR|SR|AC_UL|AC_SL|SL)[0-9,.]+/gi, '');

    // Step 3: Inject ._SL1500_ for Amazon CDN URLs to request max resolution.
    // As requested, we use _SL1500_ (or remove size codes) for highest resolution.
    const isAmazonCdn =
        highRes.includes('media-amazon.com') ||
        highRes.includes('images-amazon.com') ||
        highRes.includes('ssl-images-amazon');

    if (isAmazonCdn) {
        if (/\.[a-z]{2,4}(\?|$)/i.test(highRes)) {
            // URL has a file extension — inject before it
            highRes = highRes.replace(/(\.[a-z]{2,4})(\?|$)/i, '._SL1500_$1$2');
        } else {
            // Extensionless Amazon CDN URL — append ._SL1500_.jpg
            highRes = highRes + '._SL1500_.jpg';
        }
    }

    return highRes;
};
