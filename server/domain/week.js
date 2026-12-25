/** The Monday (UTC, 'YYYY-MM-DD') of the week a timestamp falls in. Pure. */
const weekOf = (ms) => {
    const day = new Date(ms);
    day.setUTCHours(0, 0, 0, 0);
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    return day.toISOString().slice(0, 10);
};

module.exports = { weekOf };
