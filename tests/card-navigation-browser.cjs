const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function check(browser,width) {
  const mobile = width <= 900;
  const page = await browser.newPage({viewport:{width,height:780},hasTouch:mobile});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror',err=>errors.push(err.message));
  const el = selector => page.locator(selector);
  const click = locator => mobile ? locator.tap() : locator.click();
  const back = () => click(el('.link-trail:visible .comp-return'));
  const selected = () => page.evaluate(()=>UI.selectedCardUid);
  const row = id => el('[data-card-tree-uid="'+id+'"]');
  async function checkDetail(id) {
    assert.equal(await selected(),id);
    assert(await el('#card-detail-content .detail-text').isVisible());
    const indicator = el('#card-usage');
    const label = {u2:'In Entwurf',u59:'Veröffentlicht'}[id];
    assert.equal(await indicator.isVisible(),!!label);
    if (label) {
      assert.equal(await indicator.textContent(),label);
      const border = node => getComputedStyle(node).borderTopColor;
      assert.equal(await indicator.evaluate(border),await row(id).evaluate(border));
    }
    if (mobile) {
      assert(await el('#cards-tree').isHidden());
      assert.equal(await el('#card-list-toggle').getAttribute('aria-expanded'),'false');
      const box = await el('#card-detail-content .detail-text').boundingBox();
      if (label) {
        const badge = await indicator.boundingBox();
        assert(badge.y >= 0 && badge.y + badge.height <= box.y,'usage is visible above the text');
      }
      assert(box.y >= 0 && box.y < 500,'start of text is visible');
      const pager = await el('#card-pager').boundingBox();
      const comment = el('#card-detail-content .detail-comment');
      const hasComment = await page.evaluate(()=>!!findCard(UI.selectedCardUid).comment);
      assert.equal(await comment.isVisible(),hasComment);
      const last = hasComment ? await comment.boundingBox() : box;
      if (hasComment) assert(last.y >= box.y + box.height,'comment follows text');
      const gap = pager.y - (last.y + last.height);
      assert(gap >= 0 && gap <= 24,'pager immediately follows text and optional comment');
      assert(pager.y + pager.height <= (await el('#card-metadata').boundingBox()).y);
      if (last.height < 150) {
        assert(pager.y + pager.height <= page.viewportSize().height,'short cards fit without scrolling');
      }
      assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    }
  }
  await page.goto(process.env.RILKE_TEST_URL || 'http://127.0.0.1:8000/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
  async function checkDesktopNavigation(id,key,nextId,reverseKey) {
    if (mobile) return;
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.cardTreeUid),id);
    await page.keyboard.press(key);
    assert.equal(await selected(),nextId);
    await page.keyboard.press(reverseKey);
    assert.equal(await selected(),id);
  }
  const original = await page.evaluate(()=>{
    const cards = Array.from({length:60},(_,i)=>({
      uid:'u'+i, sid:String(i+1), order:i, parentUid:null, childUids:[],status:'active',
      text:'Zeile '+i+(i===0||i===59?' Mond':''),comment:''
    }));
    cards[0].comment='Kurzer Kommentar';
    cards[0].childUids=['sub'];
    cards.push({...cards[1],uid:'sub',sid:'1.a',text:'Kind',parentUid:'u0'});
    cards[1].status='archived';
    cards[2].comment='Notiz\n'.repeat(65);
    S.cards=cards;
    S.pairRelations=[
      {uid:'ref',fromCardUid:'u0',toCardUid:'u2',origin:'manual'},
      {uid:'deep',fromCardUid:'u59',toCardUid:'u58',origin:'manual'},
      {uid:'rel',fromCardUid:'u2',toCardUid:'u59',origin:'brainstorm',positionType:'oben'}
    ];
    S.compositions=[
      makeComposition('Abend <Licht>',['u2','u59']),
      {...makeComposition('Morgen',['u59']),status:'published'}
    ];
    S.workbench={version:1,pins:['u0'],groups:[{uid:'g',name:'Nacht',cardUids:['u0'],rules:[],note:''}]};
    renderCards();
    return JSON.stringify(S);
  });
  assert.equal(await el('#card-list-toggle').isVisible(),mobile);
  assert.equal(await el('#card-pager').isVisible(),mobile);
  await click(row('u59'));
  await checkDetail('u59');
  if (mobile) {
    assert(await el('#card-next').isDisabled());
    await click(el('#card-list-toggle'));
    assert(await el('#cards-tree').isVisible());
    await click(el('#card-list-toggle'));
    await checkDetail('u59');
    await click(el('#card-list-toggle'));
  }
  await click(row('u0'));
  await checkDetail('u0');
  if (mobile) {
    assert(await el('#card-prev').isDisabled());
    await click(el('#card-next'));
    await checkDetail('sub');
    await click(el('#card-next'));
    await checkDetail('u2');
    await click(el('#card-prev'));
    await checkDetail('sub');
    await page.keyboard.press('PageUp');
    await checkDetail('u0');
  }
  await click(el('#cards-actions [data-target-card="sub"]'));
  await checkDetail('sub');
  await click(el('#cards-detail [data-target-card="u0"]'));
  await checkDetail('u0');
  await back();
  await checkDetail('sub');
  await back();
  await checkDetail('u0');

  await el('#card-search').fill('Mond');
  await click(row('u0'));
  if (mobile) {
    assert.equal(await el('#card-position').textContent(),'1 / 2');
    await click(el('#card-next'));
    await checkDetail('u59');
    await click(el('#card-prev'));
  }
  await click(el('#cards-actions .relation-link'));
  await checkDetail('u2');
  assert.equal(await el('#card-search').inputValue(),'');
  await click(el('#cards-actions [data-target-card="u59"]'));
  await checkDetail('u59');
  await back();
  await click(el('.composition-backlink'));
  assert.equal(await el('#comp-detail-title').textContent(),'Abend <Licht>');
  await click(el('.comp-card [data-target-card="u59"]'));
  await checkDetail('u59');
  await checkDesktopNavigation('u59','ArrowUp','u58','ArrowDown');
  assert.equal(await el('#cards-detail .link-trail button').count(),3);
  assert.match(await el('#cards-detail .comp-return').innerText(),/Abend <Licht>/);
  await back();
  assert(await el('#comp-detail-title').isVisible());
  await back();
  await checkDetail('u2');
  await back();
  await checkDetail('u0');
  assert.equal(await el('#card-search').inputValue(),'Mond');
  assert.equal(await el('#cards-detail .link-trail').count(),0);

  // Jump directly to an earlier, filtered origin from a deeper path.
  await click(el('#cards-actions .relation-link'));
  await click(el('.composition-backlink'));
  await click(el('.comp-card [data-target-card="u59"]'));
  await click(el('#cards-actions .relation-link'));
  await checkDetail('u58');
  const trail = el('#cards-detail .link-trail');
  assert(await trail.locator('.comp-return').isVisible());
  await click(trail.locator('summary'));
  await click(trail.getByRole('button',{name:'Karte 1',exact:true}));
  await checkDetail('u0');
  assert.equal(await el('#card-search').inputValue(),'Mond');

  await click(page.getByRole('button',{name:'Brainstorm',exact:true}));
  await click(el('#wb-groups'));
  await click(el('.wb-member .card-jump'));
  await checkDetail('u0');
  await checkDesktopNavigation('u0','PageDown','sub','PageUp');
  await back();
  assert.equal(await el('#wb-groups').getAttribute('aria-pressed'),'true');
  await click(el('#wb-pins'));
  await click(el('.brainstorm-card .card-jump'));
  await checkDetail('u0');
  await checkDesktopNavigation('u0','ArrowDown','u2','ArrowUp');
  await back();
  assert.equal(await el('#wb-pins').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>JSON.stringify(S)),original);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS navigation',width);
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try { for (const width of [375,320,820,1366]) await check(browser,width); }
  finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
