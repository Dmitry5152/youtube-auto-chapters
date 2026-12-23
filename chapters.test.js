const test = require('node:test');
const assert = require('node:assert/strict');
const {category, parseLabels, watchJson, translateItems, itemStats, planetOf,
  guideProfile, groupOf, guideDone, guideCatalog, itemTypes, mergeBookmarkRecord, titleTranslator} = require('./youtube-auto-chapters.user.js');
const jedi = guideProfile({}, ['Star Wars Jedi Survivor - Джеда: Путь убеждения']);

test('one marked chapter can contain three collectibles', () => {
  const title = 'Databank 2, Treasure 2 & Essence 1';
  const translated = translateItems(title);
  assert.equal(translated, 'Банк данных 2, Сокровище 2 и Эссенция 1');
  for (const name of [title, translated]) {
    const stats = itemStats([{title:name, done:true}, {title:'Treasure 9', done:false}], jedi);
    assert.equal(stats.size, 3);
    assert.deepEqual(stats.get('сокровище'), {label:'Сокровище', done:1, total:2});
    assert.equal(stats.get('банк данных').done, 1);
    assert.equal(stats.get('эссенция').total, 1);
  }
});

test('six essences in three indexed videos: 0/2, 3/3 and 1/1', () => {
  const rows = [
    ['Essence 1', false], ['Treasure 7 & Essence 2', false],
    ['Databank 2, Treasure 2 & Essence 1', true], ['Essence 2', true],
    ['Essence 3', true], ['Databank 1 & Essence 1', true]
  ].map(([title, done])=>({title, done}));
  assert.deepEqual(itemStats(rows,jedi).get('эссенция'), {label:'Эссенция', total:6, done:4});
  assert.equal(itemStats(rows,jedi).get('сокровище').done,1);
});

test('generic groups and aliases do not require a specific game', () => {
  const profile=guideProfile({},['Another game']);
  assert.equal(groupOf(profile,'[Зима] Первый перевал'),'Зима');
  assert.equal(groupOf(profile,'Game - Север: Лес'),'Север');
  assert.equal(groupOf(profile,'Jedha'),'Без группы');
  assert.deepEqual(itemTypes('Chest 2',profile),['Chest']);
  const custom=guideProfile({groups:'Север = Перевал | Тундра', types:'Реликвия = Relic | Артефакт',strict:true});
  assert.equal(groupOf(custom,'Путь в тундру','Тундра: тайники'),'Север');
  assert.deepEqual(itemTypes('Relic 1, Артефакт 2 + Key 1',custom),['Реликвия','Реликвия']);
  assert.deepEqual(itemTypes('3 (Руна 1/9), 4 (Монета 2/5)'),['Руна','Монета']);
  assert.deepEqual(itemTypes('Relic 1, 2 & 3'),['Relic','Relic','Relic']);
  assert.deepEqual(itemTypes('Relic 1 + Relic 1'),['Relic']);
  assert.throws(()=>guideProfile({types:'A = Key\nB = Key'}),/Два варианта/);
});

test('manual video status is opt-in and cannot change saved marks', () => {
  const r={marks:{0:'done',30:'later'}};
  assert.equal(guideDone(r,0,false,jedi),true);
  assert.equal(guideDone(r,30,true,jedi),false);
  assert.equal(guideDone(r,30,true,guideProfile({manual:true})),true);
  assert.equal(r.marks[30],'later');
});

test('translation uses literal aliases and leaves ordinary game names alone', () => {
  const translate=titleTranslator(guideProfile({types:'Ключ = Key | Key+\nКарта = Map'}));
  assert.equal(translate('Key+ 1 & Map 2, Keyboard'), 'Ключ 1 & Карта 2, Keyboard');
  assert.equal(titleTranslator(guideProfile())('Treasure 1'), 'Treasure 1');
  assert.equal(titleTranslator(jedi)('Treasure 1'), 'Сокровище 1');
});

test('imported bookmarks and duplicate timestamps do not inflate the catalog', () => {
  const chapters=[{time:0,title:'Gem 1'},{time:30,title:'Gem 2'}];
  const partial=mergeBookmarkRecord({}, {chapters});
  assert.deepEqual(guideCatalog(partial,[]),[]);
  assert.deepEqual(guideCatalog(partial,chapters),chapters);
  assert.deepEqual(guideCatalog({chapters:[...chapters,chapters[0],{time:15,title:'Old',bookmarkOnly:true}]},[]),chapters);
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
