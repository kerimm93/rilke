const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.RILKE_TEST_URL || 'http://127.0.0.1:8000/';
async function load(page) {
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
}
async function collectFromCards(browser,width) {
  const page = await browser.newPage({viewport:{width,height:820},hasTouch:width<700});
  page.setDefaultTimeout(6000);
  await load(page);
  await page.evaluate(async()=>{
    S.cards = ['Fenster','Licht','Schatten'].map((text,i)=>({
      uid:String.fromCharCode(65+i),sid:String(i+1),text,order:i,parentUid:null,
      childUids:[],comment:'',status:'active',createdAt:now(),updatedAt:now()
    }));
    await save();
    renderCards();
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const press = name => width<700 ? button(name).tap() : button(name).click();
  const action = 'Zu Gruppe hinzufügen';
  const focused = id => page.waitForFunction(id => UI.selectedCardUid === id &&
    (innerWidth <= 900 && $('card-list-toggle').getAttribute('aria-expanded') === 'false'
      ? document.activeElement.id === 'card-detail-content'
      : document.activeElement.dataset.cardTreeUid === id), id);
  await page.locator('[data-card-tree-uid="A"]').click();
  await press(action);
  await page.getByLabel('Gruppenname').fill('Nachtbilder');
  await page.getByLabel('Gruppennotiz').fill('Dämmerung');
  await press('Gruppe anlegen');
  await focused('A');
  await page.keyboard.press('ArrowDown');
  await focused('B');
  await press(action);
  await press('+ Nachtbilder');
  await focused('B');
  await press(action);
  assert(await button('✓ Nachtbilder').isDisabled());
  await page.getByLabel('Gruppenname').fill('Morgen');
  await press('Gruppe anlegen');
  await focused('B');
  await page.locator('#card-search').fill('Schatten');
  await press(action);
  await press('+ Morgen');
  await focused('C');
  assert.equal(await page.locator('#card-search').inputValue(),'Schatten');
  assert.deepEqual(await page.evaluate(()=>[UI.tab,brainstormOrder,bench().pins,S.pairRelations,S.compositions]),
    ['cards',[],[],[],[]]);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
  assert.deepEqual(await page.evaluate(()=>bench().groups.map(g=>[g.name,g.note,g.cardUids])),
    [['Nachtbilder','Dämmerung',['A','B']],['Morgen','',['B','C']]]);
  await press('Brainstorm');
  await press('Gruppen · 2');
  assert(await page.getByText('Dämmerung',{exact:true}).isVisible());
  await press('Zu Komposition');
  await press('2 · Licht');
  await press('Karten');
  await page.locator('[data-card-tree-uid="C"]').click();
  await press(action);
  await press('+ Nachtbilder');
  await focused('C');
  await press('Brainstorm');
  assert.equal(await page.locator('#bs-board ol').innerText(),'2 · Licht');
  assert(await button('3 · Schatten').isVisible());
  await page.close();
  console.log('PASS collect from cards',width);
}
async function checkUsage(browser,width) {
  const page = await browser.newPage({viewport:{width,height:700},hasTouch:width<700});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  const click = locator => width < 700 ? locator.tap() : locator.click();
  const button = name => page.getByRole('button',{name,exact:true});
  const toggle = page.getByRole('switch',{name:'In Kompositionen'});
  const tile = id => page.locator('[data-bench-id="'+id+'"]');
  await load(page);
  await page.evaluate(async()=>{
    S.cards = Array.from({length:20},(_,i)=>({
      uid:'u'+i,sid:String(i+1),text:'Zeile '+i,order:i,parentUid:null,childUids:[],
      comment:'',status:'active',createdAt:now(),updatedAt:now()
    }));
    S.compositions = [
      {...makeComposition('Tag',['u1']),status:'published'},
      makeComposition('Abend',['u0','u1']),
      {...makeComposition('Nacht',['u0','u2']),status:'finished'}
    ];
    S.workbench = {version:1,pins:['u0','u1'],groups:[]};
    await save();
    brainstormOrder = S.cards.map(c=>c.uid);
    renderCards();
  });
  await click(button('Brainstorm'));
  assert(await toggle.isChecked());
  for (const [id,label] of [['u0','In Entwurf'],['u1','Veröffentlicht'],['u2','In fertigem Werk'],['u3','']]) {
    assert.equal(await tile(id).locator('.wb-usage').textContent(),label);
    assert(await tile(id).locator('.wb-text').isVisible());
    if (label) {
      const border = node => getComputedStyle(node).borderTopColor;
      assert.equal(await tile(id).evaluate(border),await page.locator('[data-card-tree-uid="'+id+'"]').evaluate(border));
    }
  }
  if (width<700) assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await click(tile('u0').locator('.wb-text'));
  assert(await page.locator('.active.composition-unpublished').isVisible());
  assert(await page.locator('.neighbor.composition-published').isVisible());
  const snapshot = () => page.evaluate(()=>JSON.stringify([S,brainstormOrder,brainstormActiveUid,brainstormJitters]));
  const before = await snapshot();
  await click(toggle);
  assert.equal(await snapshot(),before);
  const marked = page.locator('#bs-board :is(.composition-published,.composition-unpublished,.wb-usage:not(:empty))');
  assert.equal(await marked.count(),0);
  await click(button('⟳ Neu mischen'));
  assert.equal(await marked.count(),0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
  assert(await page.locator('[data-card-tree-uid="u1"].composition-published').isVisible());
  await click(button('Brainstorm'));
  assert(!(await toggle.isChecked()));
  await click(button('Pins · 2'));
  assert.equal(await marked.count(),0);
  await toggle.press('Space');
  assert(await toggle.isChecked());
  assert.equal(await tile('u1').locator('.wb-usage').textContent(),'Veröffentlicht');
  await click(button('Gruppen · 0'));
  assert(await toggle.isHidden());
  await click(button('Entdecken'));
  assert.equal(await tile('u0').locator('.wb-usage').textContent(),'In Entwurf');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS board usage',width);
}
async function workflow(browser,width) {
  const context = await browser.newContext({viewport:{width,height:820},hasTouch:width<1000});
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>console.error(e));
  const click = async name => {
    const button = page.getByRole('button',{name,exact:true});
    if (width<1000) await button.tap(); else await button.click();
    await page.waitForFunction(()=>!_compositionMetadataSaving);
  };
  await load(page);
  await page.evaluate(async()=>{
    S.cards = Array.from({length:26},(_,i)=>({
      uid:String.fromCharCode(65+i),sid:String(i+1),text:'Zeile '+String.fromCharCode(65+i),
      parentUid:null,childUids:[],order:i,status:'active',comment:'',createdAt:now(),updatedAt:now()
    }));
    await save();
    brainstormOrder = S.cards.map(c=>c.uid);
  });
  await click('Brainstorm');
  const tile = id => page.locator('.brainstorm-card').filter({hasText:'Zeile '+id});
  const tileAction = async (id,name) => {
    await tile(id).getByRole('button',{name,exact:true}).click();
    await page.waitForFunction(()=>!_compositionMetadataSaving);
  };
  for (const id of ['A','B']) await tileAction(id,'Pin');
  await click('⟳ Neu mischen');
  for (const id of ['A','B','Z']) assert.equal(await tile(id).count(),1);
  await tileAction('B','Lösen');
  await click('⟳ Neu mischen');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
  assert.deepEqual(await page.evaluate(()=>bench().pins),['A']);
  await page.evaluate(()=>{brainstormOrder=S.cards.map(c=>c.uid);});
  await click('Brainstorm');
  if (width<700) assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth && $('bs-board').scrollWidth<=$('bs-board').clientWidth));
  for (const name of ['Nachtbilder','Morgen']) {
    await tileAction('A','+ Gruppe');
    await page.getByLabel('Gruppenname').fill(name);
    await click('Gruppe anlegen');
  }
  for (const id of 'BCDE') {
    await tileAction(id,'+ Gruppe');
    await click('+ Nachtbilder');
  }
  await click('Gruppen · 2');
  await click('Name & Notiz');
  await page.getByLabel('Gruppennotiz').fill('Nacht\nLicht');
  await click('Speichern');
  for (const [from,to,kind] of [['E','A','direct'],['D','B','before'],['B','D','before']]) {
    await click('+ Abfolge');
    for (const [label,id] of [['Erste Karte',from],['Zweite Karte',to],['Abfolge',kind]])
      await page.locator('#wb-dialog select[aria-label="'+label+'"]').selectOption(id);
    await click('Regel speichern');
  }
  assert.match(await page.locator('#wb-dialog [role=alert]').innerText(),/widerspricht/);
  await click('Schließen');
  const stored = await page.evaluate(()=>bench());
  assert.equal(stored.groups[0].rules.length,2);
  assert.deepEqual(stored.groups[1].cardUids,['A']);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>_persistenceReady);
  assert.deepEqual(await page.evaluate(()=>bench()),stored);
  await click('Brainstorm');
  await click('Gruppen · 2');
  if (width<700) assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth && $('bs-board').scrollWidth<=$('bs-board').clientWidth));
  await click('Zu Komposition');
  for (const text of ['4 · Zeile D','5 · Zeile E ↓ 1 · Zeile A','3 · Zeile C','2 · Zeile B']) await click(text);
  await click('Komposition erstellen');
  const state = await page.evaluate(()=>S);
  assert.deepEqual(state.compositions[0].cardUids,[...'DEACB']);
  assert.equal(state.compositions[0].note,'Nacht\nLicht');
  assert.equal(state.compositions[0].status,'draft');
  assert.equal(state.cards.length,26);
  assert.equal(state.pairRelations.length,0);
  assert.deepEqual(state.workbench,stored);
  await click('← Zur Werkbank');
  assert(await page.locator('#wb-groups[aria-pressed=true]').isVisible());
  // Both rules reverse the collection order. C remains unconstrained.
  await click('Zu Komposition');
  if (width === 375) await click('4 · Zeile D');
  await click('Reihenfolge ergänzen');
  const preview = await page.locator('#bs-board ol li').allTextContents();
  assert.equal(preview.length,5);
  await click('Komposition erstellen');
  const ids = await page.evaluate(async () => (await idbGetState()).compositions.at(-1).cardUids);
  assert.deepEqual([...ids].sort(),[...'ABCDE']);
  assert(ids.indexOf('D') < ids.indexOf('B'));
  assert.equal(ids.indexOf('E') + 1,ids.indexOf('A'));
  if (width === 375) assert.equal(ids[0],'D');
  assert.deepEqual(preview.map(label=>label.at(-1)),ids);
  await click('← Zur Werkbank');
  if (width===375) {
    await page.evaluate(async()=>{ await navigator.serviceWorker.ready; });
    await page.context().setOffline(true);
    const response = await page.reload({waitUntil:'domcontentloaded'});
    assert(response.fromServiceWorker());
    await page.waitForFunction(()=>_persistenceReady);
    assert.deepEqual(await page.evaluate(()=>bench()),stored);
    await page.context().setOffline(false);
    const zip = await page.evaluate(async()=>{
      await ensureJsZipLoaded();
      const blob = await new Promise(resolve=>{downloadBlob=(name,data)=>resolve(data);exportZipBackup();});
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    for (const legacy of [false,true]) {
      const other = await browser.newPage();
      other.on('dialog',dialog=>{console.log(dialog.message());return dialog.accept();});
      await load(other);
      const data = await other.evaluate(async ({zip,legacy})=>{
        const lib = await ensureJsZipLoaded();
        const archive = await lib.loadAsync(new Uint8Array(zip));
        const raw = JSON.parse(await archive.file('state/S.json').async('string'));
        if (legacy) delete raw.workbench;
        archive.file('state/S.json',JSON.stringify(raw));
        await restoreBenchBackup(await archive.generateAsync({type:'blob'}));
        return await idbGetState();
      },{zip,legacy});
      assert.equal(data.cards.length,26);
      assert.deepEqual(data.workbench,legacy ? undefined : stored);
      await other.close();
    }
  }
  const stale = await page.context().newPage();
  await load(stale);
  await page.evaluate(()=>changeBench(w=>w.pins.push('B')));
  const conflict = await stale.evaluate(async()=>{
    const error = await commitCompositionWorkflow(candidate=>{candidate.workbench.pins=[];});
    return {error,pins:(await idbGetState()).workbench.pins};
  });
  assert.match(conflict.error,/IndexedDB/);
  assert.deepEqual(conflict.pins,['A','B']);
  await context.close();
  console.log('PASS workbench',width);
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    for (const width of [320,375,820,1366]) await checkUsage(browser,width);
    for (const width of [375,1366]) await collectFromCards(browser,width);
    for (const width of [375,820,1366]) await workflow(browser,width);
  }
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
