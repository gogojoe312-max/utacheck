'use strict';
const assert = require('node:assert/strict');
exports.checkStartupRetry = async function(context, origin) {
  const page = await context.newPage();
  try {
    page.setDefaultTimeout(20000);
    await page.route(/\/app\.js(?:\?|$)/, route => route.abort('failed'), {times:1});
    await page.goto(origin);
    const retry = page.locator('#shell-loading button');
    await retry.waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>typeof normalStartupInitialized), 'undefined');
    assert.equal(await page.locator('#app').innerText(), '');
    await retry.click();
    await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
    await page.locator('#shell-loading').waitFor({state:'detached'});
    assert.equal(await retry.isVisible(), false);
    assert.ok((await page.locator('#app').innerText()).trim());
  } finally { await page.close(); }
};
