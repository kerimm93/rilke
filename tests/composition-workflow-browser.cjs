const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const url = process.env.RILKE_TEST_URL || 'http://127.0.0.1:8000/';
const poem = 'Die Nacht stand offen.\nEin Gedanke am Fenster.\nEin Vogel im Treppenhaus.';
const comment = 'Vielleicht die Zeile anders brechen.\n<img src=x onerror="window.commentInjected=true"> & < >';
const sourceCard = {
  uid:'a', sid:'1.a', text:'Ein Gedanke am Fenster.', comment:'Erste Notiz',
  status:'draft', parentUid:'b', order:1, tags:['Fenster'], childUids:[],
  createdAt:'2026-01-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z',
};

async function seed(page) {
  await page.goto(url);
  await page.waitForFunction(() => _persistenceReady);
  await page.evaluate(async card => {
    const root = (uid, sid, text, order, childUids = []) => ({
      uid, sid, text, order, childUids, parentUid:null, comment:'', status:'active',
      createdAt:'2026-01-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z',
    });
    const composition = (uid, title, cardUids, status = 'draft') => ({
      uid, title, cardUids, status, note:'Private Werknotiz',
      createdAt:'2026-01-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z',
    });
    S.cards = [root('b','1','Die Nacht stand offen.',1,['a']), card, root('c','2','Ein Vogel im Treppenhaus.',2)];
    S.compositions = [
      composition('work','Nachtstück',['b','c'],'finished'),
      composition('shared','Fenster',[]),
      composition('empty','Leere Komposition',[]),
      composition('start','Anfang',['b','c']),
      composition('end','Veröffentlichtes Gedicht',['b','c'],'published'),
      composition('stale','Geänderte Reihenfolge',['b','c']),
      composition('retry','Einfügen mit Retry',['b','c']),
    ];
    await save();
    renderCards();
  }, sourceCard);
}

function controls(page) {
  const modal = page.locator('#modal-overlay.open');
  return {
    modal,
    add: page.getByRole('button',{name:'Zu Komposition hinzufügen',exact:true}),
    search: modal.getByRole('searchbox',{name:'Titel suchen'}),
    create: modal.getByRole('button',{name:'Neue Komposition erstellen',exact:true}),
    submit: modal.locator('button[type=submit]'),
    feedback: modal.getByRole('status'),
    back: page.getByRole('button',{name:'← Zurück zu Karte 1.a',exact:true}),
    row: page.locator('[data-card-tree-uid="a"]'),
    item: page.locator('#comp-detail .comp-card').filter({hasText:sourceCard.text}),
    preview: page.locator('#comp-preview'),
    title: modal.getByRole('textbox',{name:'Titel',exact:true}),
    editor: modal.getByRole('textbox',{name:'Kartenkommentar'}),
  };
}

async function selectDestination(page, name, index, count, mobile = false) {
  const ui = controls(page);
  await activate(ui.add,mobile);
  await ui.search.fill(name.toUpperCase());
  const choices = ui.modal.locator('#comp-workflow-list button');
  assert.equal(await choices.count(),1);
  await activate(choices.first(),mobile);
  const positions = ui.modal.getByRole('radio');
  assert.equal(await positions.count(),count);
  assert.equal(await positions.nth(index).isChecked(),false,'each insertion requires a deliberate choice');
  if (mobile) await positions.nth(index).tap();
  else await positions.nth(index).check();
  assert.equal(await positions.nth(index).isChecked(),true);
  return ui;
}

async function persisted(page, uid) {
  return page.evaluate(async uid => (await idbGetState()).compositions.find(comp => comp.uid === uid),uid);
}

function activate(locator, mobile) {
  return mobile ? locator.tap() : locator.click();
}

async function clickAndClose(ui, mobile = false) {
  await activate(ui.submit,mobile);
  await ui.modal.waitFor({state:'hidden'});
}

async function exerciseWorkflow(page, mobile) {
  await seed(page);
  const ui = controls(page);
  await activate(ui.row,mobile);
  assert.doesNotMatch(await ui.row.getAttribute('class'),/composition-unpublished/);
  const usage = page.locator('#card-usage');
  assert(await usage.isHidden());
  await selectDestination(page,'Nachtstück',1,3,mobile);
  assert.deepEqual(await ui.modal.locator('.comp-insert-card .text').allTextContents(),[
    'Die Nacht stand offen.','Ein Vogel im Treppenhaus.',
  ]);
  await clickAndClose(ui,mobile);
  assert.deepEqual((await persisted(page,'work')).cardUids,['b','a','c']);
  assert.equal((await persisted(page,'work')).status,'finished');
  assert.deepEqual(await page.evaluate(() => ({card:findCard('a'), pairs:S.pairRelations, tab:UI.tab, selected:UI.selectedCardUid})),
    {card:sourceCard,pairs:[],tab:'cards',selected:'a'});
  assert.match(await ui.row.getAttribute('class'),/composition-unpublished/);
  assert(await usage.isVisible());
  assert.equal(await usage.textContent(),'In fertigem Werk');
  await selectDestination(page,'Fenster',0,1,mobile);
  await clickAndClose(ui,mobile);
  assert.deepEqual((await persisted(page,'shared')).cardUids,['a']);
  assert.equal(await usage.textContent(),'In Entwurf');

  await ui.add.click();
  await ui.search.fill('Nachtstück');
  const included = ui.modal.getByRole('button',{name:/Nachtstück.*Fertig.*3 Karten.*Bereits enthalten/});
  assert.equal(await included.isDisabled(),true);
  await ui.modal.getByRole('button',{name:'Abbrechen'}).click();
  await page.locator('#card-search').fill(sourceCard.comment);
  await activate(page.getByRole('button',{name:/Komposition Nachtstück, Fertig, öffnen/}),mobile);
  assert.equal(await page.evaluate(() => document.activeElement.id),'comp-detail-title');
  assert.equal(await ui.back.isVisible(),true);
  assert.deepEqual(await page.locator('.comp-card .text').allTextContents(),poem.split('\n'));
  assert.equal(await ui.preview.textContent(),poem);
  assert.equal(await ui.item.locator('.detail-comment').textContent(),sourceCard.comment);

  await activate(ui.item.getByRole('button',{name:'Kommentar bearbeiten'}),mobile);
  await ui.editor.fill('Abgebrochener Entwurf');
  await page.evaluate(() => document.querySelector('.comp-return').click());
  assert.equal(await ui.editor.inputValue(),'Abgebrochener Entwurf','return action must respect an open edit');
  await ui.modal.getByRole('button',{name:'Abbrechen'}).click();
  assert.equal((await page.evaluate(() => findCard('a'))).comment,sourceCard.comment);
  await activate(ui.item.getByRole('button',{name:'Kommentar bearbeiten'}),mobile);
  await ui.editor.fill(comment);
  await clickAndClose(ui,mobile);
  await page.waitForFunction(() => document.activeElement.matches('.comp-card-comment button'));
  assert.equal(await ui.item.locator('.detail-comment').textContent(),comment);
  assert.equal(await ui.item.locator('img').count(),0);
  assert.equal(await page.evaluate(() => window.commentInjected),undefined);
  assert.equal(await ui.preview.textContent(),poem);
  const copied = await page.evaluate(() => {
    const original = copyToClipboard;
    try {
      var text;
      copyToClipboard = value => { text = value; };
      copyCompText();
      return text;
    } finally { copyToClipboard = original; }
  });
  assert.equal(copied,poem);
  const savedCard = await page.evaluate(async () => (await idbGetState()).cards.find(card => card.uid === 'a'));
  assert.notEqual(savedCard.updatedAt,sourceCard.updatedAt);
  assert.deepEqual(savedCard,{...sourceCard,comment,updatedAt:savedCard.updatedAt});
  assert.equal(await page.evaluate(() => buildRilkeSyncState(S).cards.find(card => card.uid === 'a').comment),comment);

  await page.locator('#comp-list .comp-item').filter({hasText:'Fenster'}).click();
  assert.equal(await ui.item.locator('.detail-comment').textContent(),comment);
  await activate(ui.back,mobile);
  await page.waitForFunction(mobile => mobile ?
    document.activeElement.id === 'card-detail-content' :
    document.activeElement.dataset.cardTreeUid === 'a', mobile);
  assert.equal(await page.locator('#card-detail-content .detail-comment').textContent(),comment);
  assert.equal(await page.locator('#card-search').inputValue(),'','a stale filter must not select a different card');
  await activate(ui.add,mobile);
  await activate(ui.create,mobile);
  await ui.title.fill('Direkt komponiert');
  await clickAndClose(ui,mobile);
  const created = await page.evaluate(async () => (await idbGetState()).compositions.find(c => c.title === 'Direkt komponiert'));
  assert.deepEqual(created.cardUids,['a']);
  assert.equal(created.status,'draft');
  assert.equal(created.createdAt,created.updatedAt);
  assert.equal(await page.evaluate(() => UI.selectedCardUid),'a');
  await page.getByRole('button',{name:/Komposition Direkt komponiert.*öffnen/}).waitFor();

  if (mobile) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await page.evaluate(async () => {
      const cards = Array.from({length:15},(_, index) => ({
        ...findCard('c'), uid:'long-'+index, sid:String(10+index), order:10+index,
      }));
      S.cards.push(...cards);
      S.compositions.push(makeComposition('Lange Komposition',cards.map(card => card.uid)));
      await save();
    });
    await selectDestination(page,'Lange Komposition',15,16,true);
    const list = ui.modal.locator('.comp-workflow-list');
    assert.equal(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0),true);
    await clickAndClose(ui,true);
    assert.equal(await page.evaluate(() => S.compositions.find(c => c.title === 'Lange Komposition').cardUids.at(-1)),'a');
    return;
  }
  await page.reload();
  await page.waitForFunction(() => _persistenceReady);
  await ui.row.click();
  assert.equal(await page.locator('#card-detail-content .detail-comment').textContent(),comment);
  await page.getByRole('button',{name:/Komposition Nachtstück.*öffnen/}).click();
  assert.equal(await ui.preview.textContent(),poem);
  assert.equal(await ui.item.locator('.detail-comment').textContent(),comment);
  const otherCard = page.locator('.comp-card').filter({hasText:'Die Nacht stand offen.'});
  assert.equal(await otherCard.locator('.detail-comment').textContent(),'Noch kein Kommentar');
  await otherCard.getByRole('button',{name:'Kommentar hinzufügen'}).click();
  await ui.editor.fill('Neue Randnotiz');
  await clickAndClose(ui);
  assert.equal(await otherCard.locator('.detail-comment').textContent(),'Neue Randnotiz');
  await otherCard.getByRole('button',{name:'Kommentar bearbeiten'}).click();
  await ui.editor.fill('');
  await clickAndClose(ui);
  assert.equal(await otherCard.locator('.detail-comment').textContent(),'Noch kein Kommentar');
  assert.equal(await page.evaluate(async () => (await idbGetState()).cards.find(card => card.uid === 'b').comment),'');
  await page.getByRole('button',{name:'Karten',exact:true}).click();
  await page.getByRole('button',{name:'Komposition',exact:true}).click();
  assert.equal(await ui.back.count(),0,'direct tab entry must not retain the origin');
}

async function exerciseFailures(page) {
  const ui = controls(page);
  await page.getByRole('button',{name:'Karten',exact:true}).click();
  for (const [name,uid,index,count,order] of [
    ['Leere Komposition','empty',0,1,['a']],
    ['Anfang','start',0,3,['a','b','c']],
    ['Veröffentlichtes Gedicht','end',2,3,['b','c','a']],
  ]) {
    await selectDestination(page,name,index,count);
    await clickAndClose(ui);
    assert.deepEqual((await persisted(page,uid)).cardUids,order);
  }
  assert.match(await ui.row.getAttribute('class'),/composition-published/);
  assert.equal(await page.locator('#card-usage').textContent(),'Veröffentlicht');
  assert.equal((await persisted(page,'end')).status,'published');

  await selectDestination(page,'Geänderte Reihenfolge',1,3);
  await page.evaluate(() => moveCompCard('stale',0,1));
  await ui.submit.click();
  assert.match(await ui.feedback.textContent(),/Reihenfolge wurde geändert/);
  assert.equal(await ui.modal.locator('input:checked').count(),0);
  await ui.modal.getByRole('radio').nth(1).check();
  await clickAndClose(ui);
  assert.deepEqual((await persisted(page,'stale')).cardUids,['c','a','b']);

  await selectDestination(page,'Einfügen mit Retry',1,3);
  await page.evaluate(() => {
    window.realSetState = idbSetState;
    window.failedWrites = 0;
    idbSetState = async () => { failedWrites++; throw new Error('simulierter Schreibfehler'); };
  });
  await ui.submit.click();
  await ui.feedback.filter({hasText:'Speichern fehlgeschlagen'}).waitFor();
  assert.equal(await ui.modal.getByRole('radio').nth(1).isChecked(),true);
  assert.deepEqual((await persisted(page,'retry')).cardUids,['b','c']);
  assert.deepEqual(await page.evaluate(() => findComp('retry').cardUids),['b','c']);
  assert.equal(await page.evaluate(() => failedWrites),1);
  await page.evaluate(() => { idbSetState = realSetState; });
  await clickAndClose(ui);
  assert.deepEqual((await persisted(page,'retry')).cardUids,['b','a','c']);

  await ui.add.click();
  await ui.create.click();
  await ui.title.fill('   ');
  await ui.submit.click();
  assert.equal(await ui.feedback.textContent(),'Titel fehlt.');
  await ui.title.fill('Erstellen mit Retry');
  await page.evaluate(() => { idbSetState = async () => { throw new Error('simulierter Schreibfehler'); }; });
  await ui.submit.click();
  await ui.feedback.filter({hasText:'Speichern fehlgeschlagen'}).waitFor();
  assert.equal(await ui.title.inputValue(),'Erstellen mit Retry');
  assert.equal(await page.evaluate(async () => (await idbGetState()).compositions.some(c => c.title === 'Erstellen mit Retry')),false);
  assert.equal(await page.evaluate(() => S.compositions.some(c => c.title === 'Erstellen mit Retry')),false);
  await page.evaluate(() => {
    window.commitCount = 0;
    idbSetState = (...args) => {
      commitCount++;
      return new Promise((resolve,reject) => {
        window.releaseCommit = () => realSetState(...args).then(resolve,reject);
      });
    };
  });
  await ui.submit.click();
  await page.waitForFunction(() => window.releaseCommit);
  await page.evaluate(() => {
    const form = document.getElementById('composition-workflow');
    form.dispatchEvent(new Event('submit',{cancelable:true}));
    closeModal();
  });
  assert.equal(await ui.modal.isVisible(),true);
  assert.equal(await page.evaluate(() => commitCount),1);
  assert.equal(await page.evaluate(() => S.compositions.some(c => c.title === 'Erstellen mit Retry')),false);
  await page.evaluate(() => { releaseCommit(); idbSetState = realSetState; });
  await ui.modal.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(async () => (await idbGetState()).compositions.filter(c => c.title === 'Erstellen mit Retry').map(c => c.cardUids)),[['a']]);

  await ui.add.click();
  await ui.create.click();
  await ui.title.fill('Schreibschutz');
  await page.evaluate(() => { _storageReadOnly = true; });
  await ui.submit.click();
  await ui.feedback.filter({hasText:'schreibgeschützt'}).waitFor();
  await page.evaluate(() => { _storageReadOnly = false; findCard('a').status = 'archived'; });
  await ui.submit.click();
  assert.equal(await ui.feedback.textContent(),'Die Ausgangskarte ist nicht mehr verfügbar.');
  await ui.modal.getByRole('button',{name:'Abbrechen'}).click();
  await page.evaluate(() => { findCard('a').status = 'draft'; });

  await page.getByRole('button',{name:/Komposition Nachtstück.*öffnen/}).click();
  await ui.item.getByRole('button',{name:'Kommentar bearbeiten'}).click();
  await ui.editor.fill('Ein Versuch nach Schreibfehler');
  await page.evaluate(() => {
    updateCard('b',{text:'Frühere Änderung vor dem Speichern'});
    idbSetState = async (state,guard) => {
      if (guard) throw new Error('simulierter Schreibfehler');
      return realSetState(state);
    };
  });
  await ui.submit.click();
  await ui.feedback.filter({hasText:'Speichern fehlgeschlagen'}).waitFor();
  assert.equal(await ui.editor.inputValue(),'Ein Versuch nach Schreibfehler');
  assert.equal(await page.evaluate(() => findCard('a').comment),comment);
  assert.equal(await page.evaluate(async () => (await idbGetState()).cards.find(card => card.uid === 'a').comment),comment);
  await page.waitForFunction(async () => (await idbGetState()).cards.find(card => card.uid === 'b').text === 'Frühere Änderung vor dem Speichern');

  await page.evaluate(() => {
    idbSetState = (...args) => new Promise((resolve,reject) => {
      window.releaseComment = () => realSetState(...args).then(resolve,reject);
    });
  });
  await ui.submit.click();
  await page.waitForFunction(() => window.releaseComment);
  await page.evaluate(() => {
    openEditCompModal('work');
    document.getElementById('m-comp-note').value = 'Anderer ungespeicherter Modalentwurf';
    releaseComment();
    idbSetState = realSetState;
  });
  await page.waitForFunction(() => findCard('a').comment === 'Ein Versuch nach Schreibfehler');
  assert.equal(await ui.modal.locator('#m-comp-note').inputValue(),'Anderer ungespeicherter Modalentwurf');
  await ui.modal.getByRole('button',{name:'Abbrechen'}).click();
  assert.equal(await ui.item.locator('.detail-comment').textContent(),'Ein Versuch nach Schreibfehler');

  await page.evaluate(() => { findCard('a').status = 'archived'; renderCompDetail(); });
  assert.equal(await ui.back.count(),0);
  await page.evaluate(() => { S.cards = S.cards.filter(card => card.uid !== 'a'); renderCompDetail(); });
  assert.equal(await ui.back.count(),0);
}

async function exerciseConcurrentWrite(context, page) {
  await page.reload();
  await page.waitForFunction(() => _persistenceReady);
  const ui = controls(page);
  await ui.row.click();
  await page.getByRole('button',{name:/Komposition Nachtstück.*öffnen/}).click();
  await ui.item.getByRole('button',{name:'Kommentar bearbeiten'}).click();
  await ui.editor.fill('Entwurf im ersten Tab');
  const other = await context.newPage();
  await other.goto(url);
  await other.waitForFunction(() => _persistenceReady);
  await other.evaluate(async () => {
    updateCard('a',{text:'Neuerer Kartentext aus zweitem Tab'});
    clearTimeout(_saveTimer); _saveTimer = null;
    await save();
  });
  await ui.submit.click();
  await ui.feedback.filter({hasText:'IndexedDB wurde inzwischen geändert'}).waitFor();
  assert.equal(await ui.editor.inputValue(),'Entwurf im ersten Tab');
  const durable = await page.evaluate(async () => (await idbGetState()).cards.find(card => card.uid === 'a'));
  assert.equal(durable.text,'Neuerer Kartentext aus zweitem Tab');
  assert.equal(durable.comment,'Ein Versuch nach Schreibfehler');
  await other.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const desktop = await browser.newContext({viewport:{width:1280,height:900}});
    const page = await desktop.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await exerciseWorkflow(page,false);
    await exerciseFailures(page);
    await exerciseConcurrentWrite(desktop,page);
    assert.deepEqual(errors,[]);
    await desktop.close();

    const mobile = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const mobilePage = await mobile.newPage();
    mobilePage.on('pageerror', error => errors.push(error));
    await exerciseWorkflow(mobilePage,true);
    assert.deepEqual(errors,[]);
    await mobile.close();
    console.log('PASS composition workflow (desktop and 390px mobile): positions, membership, creation, navigation, comments, preview, reload, write failures, retry and cross-tab guard');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
