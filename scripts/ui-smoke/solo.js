/** Playing from the front page, and what a finished game leads to: the numbers, the replay, the rankings, a Discord call. */

const START = 'button[aria-label="Start Beginner game"]';
const JOINED = `document.querySelectorAll('[role=grid] [role=gridcell]').length === 81`;

module.exports = async function solo(page, guest, { client, check }) {
    console.log('\n\x1b[1m--- SOLO ---\x1b[0m');
    const settles = (tab, expression) => tab.waitFor(expression, { timeout: 15000 }).then(() => true, () => false);

    await page.goto(client);
    await page.waitFor(`!!document.querySelector('[data-solo-cell="40"]')`, { timeout: 30000 });
    check(await page.evaluate(`return document.querySelectorAll('[role=grid]').length === 0;`),
        'the front-page board is a picture, not a second grid');
    await page.evaluate(`document.querySelector('label input[value=beginner]').closest('label').click(); return true;`);
    await page.waitFor(`!!document.querySelector('${START}')`, { timeout: 5000 });
    await page.evaluate(`document.querySelector('[data-solo-cell="40"]').click(); return true;`);
    check(await settles(page, JOINED), 'one click on it starts a real game');
    check(await settles(page, `[...document.querySelectorAll('[role=gridcell]')].some(c => !c.getAttribute('aria-label').startsWith('Unrevealed'))`),
        'and that click is already played');

    // Open covered cells until the game ends: a mine nearly always comes first, and a win serves as well.
    await page.evaluate(`
        for (let i = 0; i < 90 && !document.querySelector('#dialog-game-summary[open]'); i++) {
            const cell = [...document.querySelectorAll('[role=gridcell]')].find(c => c.getAttribute('aria-label').startsWith('Unrevealed'));
            if (!cell) break;
            (cell.querySelector('div') || cell).click();
            await new Promise(r => setTimeout(r, 100));
        }
        return true;
    `);
    check(await settles(page, `/3BV\\/s/.test(document.querySelector('#dialog-game-summary[open]')?.textContent || '')`),
        'the summary shows 3BV, speed and efficiency');

    // Needs Postgres, which the smoke stack does not promise.
    const SHARE = `[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Share replay')`;
    if (await page.evaluate(`return !!${SHARE};`)) {
        await page.evaluate(`${SHARE}.click(); return true;`);
        check(await settles(page, `[...document.querySelectorAll('dialog[open] button')].some(b => b.textContent === 'Copy replay link')`),
            'the replay can be shared');
    } else {
        console.log('  SKIP  sharing a replay (this server has no database)');
    }

    await page.goto(`${client}/rankings`);
    check(await settles(page, `document.querySelectorAll('input[name=rankingBoard]').length === 3 && !/Loading/.test(document.querySelector('main').textContent)`),
        'the rankings page settles');

    const call = `${client}/?instance_id=smoke-${Date.now()}&frame_id=f&platform=desktop`;
    const enter = async (tab, name) => {
        await tab.goto(call);
        await tab.waitFor(`!!document.querySelector('input[aria-label="Your name"]')`, { timeout: 30000 });
        await tab.evaluate(`
            const input = document.querySelector('input[aria-label="Your name"]');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(name)});
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(r => setTimeout(r, 50));
            document.querySelector('form button[type=submit]').click();
            return true;
        `);
    };
    await Promise.all([enter(page, 'CallerOne'), enter(guest, 'CallerTwo')]);
    const both = `document.body.innerText.includes('CallerOne') && document.body.innerText.includes('CallerTwo')`;
    check(await settles(page, `${JOINED} && ${both}`) && await settles(guest, `${JOINED} && ${both}`),
        'two people in one Discord call land on one board');
    check(await page.evaluate(`return !document.querySelector('header nav');`), 'with no site navigation around it');
};
