/** Solo play: one row, and the controller answers its own refusals. */

const { startSolo } = require('../controllers/soloController');

const start = async ({ socket, payload }) => await startSolo({ socket, ...payload });

module.exports = { start };
