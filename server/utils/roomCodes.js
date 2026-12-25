/** Server-minted room codes, for rooms nobody typed a code for. */

const crypto = require('crypto');
const roomRepo = require('../data/roomRepo');

/** No ambiguous glyphs: the code is shown and passed on. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODE_ATTEMPTS = 5;

const randomCode = (prefix) => {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return `${prefix}-${code}`;
};

/**
 * A code no live room holds. Collision-checked because room codes are user
 * text, so `QM-ABC123` can exist by hand. Throws; the caller answers with its own error.
 */
const mintRoomCode = async (prefix) => {
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
        const code = randomCode(prefix);
        if (!(await roomRepo.exists(code))) return code;
    }
    throw new Error(`Could not mint a free ${prefix} room code`);
};

module.exports = { mintRoomCode };
