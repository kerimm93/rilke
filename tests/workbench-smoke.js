const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync('index.html','utf8');
const model = html.slice(html.indexOf('function benchOrder('),html.indexOf('function createDefaultState('));
const order = require('node:vm').runInNewContext(model+'\nbenchOrder');
const group = (...edges) => ({
  cardUids:[...'ABCDE'],
  rules:edges.map(([from,to,flag])=>({from,to,direct:flag==='!'}))
});
for (const rules of [['AB','BA'],['AB','BC','CA'],['AA'],['AB!','AC!'],['AC!','BC!'],
  ['AB!','BA!'],['AB!','AC','CB'],['AB!','CD!','AD','CB'],['AB!','BC!','CA'],['AZ']]) {
  assert.throws(()=>order(group(...rules)),/widerspricht/);
}
const g = group('AB!','DE');
assert.throws(()=>order(g,['B']));
assert.throws(()=>order(g,['E']));
assert.throws(()=>order(g,['A','A']));
assert.equal(order(g,['D','A','C','E']).selected.join(''),'DABCE');
assert.equal(order(group('AB!','BC!','AC'),['A']).selected.join(''),'ABC');
for (const rules of [['EA!'],['DB'],['EA!','DB'],['EA!','AD!','DB']]) {
  const partial = group(...rules);
  for (const prefix of [[],['C']]) {
    const {completion} = order(partial,prefix);
    const ids = order(partial,completion).selected.join('');
    assert(ids.startsWith(prefix.join('')));
    assert.equal([...ids].sort().join(''),'ABCDE');
    for (const [a,b,flag] of rules) {
      assert(ids.indexOf(a) < ids.indexOf(b));
      if (flag === '!') assert(ids.includes(a+b));
    }
  }
}
// Compare every sequence offered to the user against brute force on five cards.
function permutations(ids) {
  return ids.length ? ids.flatMap(x=>permutations(ids.filter(y=>y!==x)).map(rest=>x+rest)) : [''];
}
function offered(group,prefix=[]) {
  const {choices,selected} = order(group,prefix);
  return choices.length ? Array.from(choices).flatMap(block=>offered(group,prefix.concat(block[0]))) : [selected.join('')];
}
assert.deepEqual(offered(g).sort(),permutations(g.cardUids).filter(s=>s.includes('AB') && s.indexOf('D')<s.indexOf('E')).sort());
console.log('PASS workbench contradictions, direct chains, all valid completions');
