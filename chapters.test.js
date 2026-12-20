const test = require('node:test');
const assert = require('node:assert/strict');
const {category, parseLabels, watchJson} = require('./youtube-auto-chapters.user.js');

test('watch page recovery reads only JSON and handles braces in descriptions', () => {
  const data = {videoDetails:{shortDescription:'0:00 "}"\n0:20 Box {1}'}};
  const html = '<script>var ytInitialPlayerResponse = '+JSON.stringify(data)+'; other();</script>';
  assert.deepEqual(watchJson(html,'ytInitialPlayerResponse'),data);
  assert.equal(watchJson(html,'ytInitialData'),null);
  assert.equal(watchJson('ytInitialData = {invalid}', 'ytInitialData'),null);
});

test('collectibles share a category across different chapter and item numbers', () => {
  for (const name of ['1 (Стручки семян 1/19)', '3 (Стручки семян 2/19)', 'Стручки семян 3 из 19']) {
    assert.equal(category(name), 'Стручки семян');
  }
  assert.equal(category('Seed Pod 2 of 19'), 'Seed Pod');
  assert.equal(category('Area 51'), 'Area 51');
});

const items = [{key:'0:10', original:'Pod'}, {key:'0:30', original:'Chest'}];
test('label changes are keyed, may be partial, and support resetting to the original', () => {
  assert.deepEqual([...parseLabels('0:30 Сундук\r\n0:10 Pod', items)], [['0:30','Сундук'], ['0:10','']]);
  assert.deepEqual([...parseLabels('0:10 Стручок', items)], [['0:10','Стручок']]);
  assert.equal(parseLabels('abcdefghijk Кобо', [{key:'abcdefghijk', original:'Koboh'}]).get('abcdefghijk'), 'Кобо');
});

test('invalid input is rejected before applying any changes', () => {
  for (const line of ['0:10 Дубль', '0:40 Лишнее', '0:30', 'Заголовок']) {
    assert.throws(() => parseLabels('0:10 Стручок\n'+line, items), /Строка 2/);
  }
  assert.throws(() => parseLabels('', items));
});
