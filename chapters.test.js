const test = require('node:test');
const assert = require('node:assert/strict');
const {category, parseLabels, watchJson, translateItems, itemStats, planetOf} = require('./youtube-auto-chapters.user.js');

test('one marked chapter can contain three collectibles', () => {
  const title = 'Databank 2, Treasure 2 & Essence 1';
  const translated = translateItems(title);
  assert.equal(translated, 'Банк данных 2, Сокровище 2 и Эссенция 1');
  for (const name of [title, translated]) {
    const stats = itemStats([{title:name, done:true}, {title:'Treasure 9', done:false}]);
    assert.equal(stats.size, 3);
    assert.deepEqual(stats.get('сокровище'), {label:'Сокровище', done:1, total:2});
    assert.equal(stats.get('банк данных').done, 1);
    assert.equal(stats.get('эссенция').total, 1);
  }
});

test('planet grouping handles aliases, originals and unknown names', () => {
  assert.equal(planetOf('Джеда: Засушливые равнины', 'Arid Flats'), 'Джеда');
  assert.equal(planetOf('Локация', 'Koboh - Outpost'), 'Кобо');
  assert.equal(planetOf('Кобох: Шахта'), 'Кобо');
  assert.equal(planetOf('Кобольд'), 'Другие локации');
});

test('chapter editor accepts padded timestamps and detects equivalent duplicates', () => {
  const rows = [{key:'1:37', original:'Chest 1'}];
  assert.equal(parseLabels('01:37 Сундук 1', rows).get('1:37'), 'Сундук 1');
  assert.throws(() => parseLabels('01:37 A\n1:37 B', rows), /повторяется/);
});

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
