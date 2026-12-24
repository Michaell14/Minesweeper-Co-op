const crypto = require('crypto');

/** An unguessable id for a link anyone may open: a replay or a public profile. */
const newPublicId = () => crypto.randomBytes(9).toString('base64url');

module.exports = { newPublicId };
