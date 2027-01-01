const test = require('node:test');
const assert = require('node:assert/strict');
const {category, parseLabels, watchJson, translateItems, itemStats, planetOf, uniqueTerms, termChanges,
  guideProfile, groupOf, guideDone, guideCatalog, itemTypes, mergeBookmarkRecord, titleTranslator,
  translationRequest, replaceTerm, batchChanges, applyNames, writeBatch} = require('./youtube-auto-chapters.user.js');
const jedi = guideProfile({}, ['Star Wars Jedi Survivor - Джеда: Путь убеждения']);

test('reverse playback detects frame rates despite repeated frames and missed callbacks',()=>{
  const {reverseFps}=require('./youtube-auto-chapters.user.js');
  assert.equal(reverseFps([0,.034,.017,.016]),60);
  assert.equal(reverseFps([0,.034,.066,.033]),30);
  assert.equal(reverseFps([.020,.040]),50);
  assert.equal(reverseFps([.042,.083]),24);
  assert.equal(reverseFps([0,0]),60);
});

test('reverse playback preserves speed up to 60 steps per second and stops at zero',()=>{
  const {reverseTarget}=require('./youtube-auto-chapters.user.js');
  for(const fps of [24,30,50,60])for(const rate of [0.5,1,2]){
    let t=6;
    for(let i=0;i<fps;i++)t=reverseTarget(t,rate,fps,1000/fps).target;
    assert.ok(Math.abs(t-(6-rate))<1e-10);
  }
  assert.equal(reverseTarget(0.01,1,60,17).target,0);
});

test('slow reverse seeks keep real-time speed without jumping after buffering',()=>{
  const {reverseTarget}=require('./youtube-auto-chapters.user.js');
  for(const rate of [.25,.5,.75,1,1.25,1.5,2,3,4]){
    let time=10,clock=0;
    for(let now=80;now<=2000;now+=80){
      const step=reverseTarget(time,rate,60,now-clock);
      clock+=step.advance;
      time=step.target;
    }
    assert.ok(Math.abs(time-(10-2*rate))<1e-9);
  }
  assert.deepEqual(reverseTarget(10,1,60,4000),{target:9.5,advance:500});
});

test('horizontal chapter cards fill bare timestamps by time, preserving named chapters',()=>{
  const {pageChapters,parse}=require('./youtube-auto-chapters.user.js');
  const card=(time,title,videoId='a')=>({macroMarkersListItemRenderer:{
    timeDescription:{simpleText:time},title:{runs:[{text:title}]},onTap:{watchEndpoint:{videoId}}
  }});
  const cards=[card('1:02','Сундук'),card('0:00','Авто'),card('0:20','Банк данных'),card('0:20','Чужая глава','b')];
  const data={currentVideoEndpoint:{watchEndpoint:{videoId:'a'}},engagementPanels:[
    {engagementPanelSectionListRenderer:{content:{structuredDescriptionContentRenderer:{
      items:[{horizontalCardListRenderer:{cards}}]
    }}}}
  ]};
  const html='var ytInitialData = '+JSON.stringify(data)+';';
  const player=shortDescription=>'var ytInitialPlayerResponse = '+JSON.stringify({videoDetails:{videoId:'a',shortDescription}})+';';
  assert.deepEqual(pageChapters(html+player('0:00 Пролог\n0:20\n1:02'),'a').map(c=>c.title),['Пролог','Банк данных','Сундук']);
  assert.deepEqual(pageChapters(html,'a').map(c=>c.title),['Авто','Банк данных','Сундук']);
  assert.deepEqual(pageChapters(html+player('0:00 Пролог\n0:21\n1:02'),'a').map(c=>c.title),['Пролог','Фрагмент 0:21','Сундук']);
  assert.deepEqual(parse('00:00\nПролог\n0:20\nБанк данных').map(c=>c.title),['Пролог','Банк данных']);
  assert.deepEqual(parse('0:00\n0:00 Пролог\n0:20 Сундук').map(c=>c.title),['Пролог','Сундук']);
  assert.deepEqual(guideCatalog({chapters:parse('0:00 Пролог\n0:20')},parse('0:00 Авто\n0:20 Сундук')).map(c=>c.title),['Пролог','Сундук']);
});

test('playlist indexing reads escaped mobile descriptions only for the requested video',()=>{
  const {pageChapters}=require('./youtube-auto-chapters.user.js');
  const content="00:00 Начало\n00:19 Кобо\n04:01 Jedi's Path";
  const data={currentVideoEndpoint:{watchEndpoint:{videoId:'vTfDaqkbG0k'}},
    engagementPanels:[{engagementPanelSectionListRenderer:{content:{structuredDescriptionContentRenderer:{
      items:[{expandableVideoDescriptionBodyRenderer:{attributedDescriptionBodyText:{content}}}]
    }}}}]};
  const escaped=JSON.stringify(JSON.stringify(data)).slice(1,-1).replaceAll('\\"','\\x22').replaceAll("'","\\'");
  const html="var ytInitialPlayerResponse = null; var ytInitialData = '"+escaped+"';";
  assert.deepEqual(pageChapters(html,'vTfDaqkbG0k').map(c=>c.time),[0,19,241]);
  assert.throws(()=>pageChapters(html,'other'),/описание/);
});

test('playlist indexing separates missing timestamps from blocked and unknown pages',()=>{
  const {pageChapters}=require('./youtube-auto-chapters.user.js');
  const page=data=>'var ytInitialPlayerResponse = '+JSON.stringify(data);
  assert.deepEqual(pageChapters(page({videoDetails:{videoId:'a',shortDescription:'No timestamps'}}),'a'),[]);
  assert.throws(()=>pageChapters(page({playabilityStatus:{status:'LOGIN_REQUIRED'}}),'a'),/LOGIN_REQUIRED/);
  assert.throws(()=>pageChapters('<html></html>','a'),/описание/);
});

function transferFixture(names,done=[]){
  return {list:names.map((name,time)=>({time,name})),record:{marks:Object.fromEntries(done.map(t=>[t,'done']))}};
}
test('location suggestions require an unambiguous different video',()=>{
  const {sameLocation}=require('./youtube-auto-chapters.user.js');
  const original={key:'4Nfu7a0QnEQ',name:'Star Wars Jedi Survivor - Кобо: Место крушения в ущелье (Все коллекционные предметы)'};
  const target={key:'other',name:'Кобо: Место крушения в ущелье'};
  assert.equal(sameLocation([original],target),original);
  assert.equal(sameLocation([original],original),null);
  assert.equal(sameLocation([original,{...original,key:'third'}],target),null);
  assert.equal(sameLocation([original],{...target,name:'Джеда: Место крушения в ущелье'}),null);
});
test('one click transfers only unique equal titles and protects bookmarks and repeats',()=>{
  const {quickTransfers}=require('./youtube-auto-chapters.user.js');
  const a={key:'a',name:'Кобо',...transferFixture(['a','b'],[0,1])};
  const b={key:'b',name:'  КОБО ',...transferFixture(['a','b','c'],[1])};
  b.record.marks[2]='later';
  const c={key:'c',name:'Джеда',...transferFixture(['Chest #2 (Undercut Hair)','Chest #1'],[0])};
  const d={key:'d',name:'Джеда',...transferFixture(['Сундук №2','Сундук №7 (Undercut Hair)'])};
  const plan=quickTransfers([a,c],[b,d]);
  assert.deepEqual([...plan.get('b').selected],[0]);
  assert.deepEqual([...plan.get('d').selected],[1]);
  assert.equal(quickTransfers([a],[b,{...b,key:'other'}]).size,0);
  assert.equal(quickTransfers([a,{...a,key:'other'}],[b]).size,0);
  assert.equal(quickTransfers([a],[{...b,name:'Кобо (Побочные задания)'}]).size,0);
  assert.equal(quickTransfers([a],[a]).size,0);
  assert.deepEqual([...quickTransfers([a],[{...b,...transferFixture([])}]).get('b').selected],[null]);
});
test('Path of Restoration transfers five finds and flags two extra chapters in both directions',()=>{
  const {quickTransfers}=require('./youtube-auto-chapters.user.js');
  const title='Star Wars Jedi Survivor - Джеда: Путь восстановления';
  const a={key:'a',name:title+' (Головоломка и все коллекционные предметы)',...transferFixture(
    ['Databank 1','Databank 2','Chest 1','Solving the Path of Restoration Puzzle','Databank 3 & Essence'],[0,1,2,3,4])};
  const b={key:'b',name:title+' (Все коллекционные предметы)',...transferFixture(
    ['Начало','1 (Банк данных 1/3)','(Охотник за головами "Юхонг")','3 (Банк данных 2/3)','3 (Сундук 1/1)','4 (Банк данных 3/3)','5 (Эссенция 1/1)'])};
  const plan=quickTransfers([a],[b]).get('b');
  assert.deepEqual([...plan.selected],[1,3,4,5,6]);
  assert.deepEqual([...plan.review],[0,2]);
  delete a.record.marks[0];
  assert.deepEqual([...quickTransfers([a],[b]).get('b').selected],[4,6]);
  b.record.marks={1:'done',3:'done',4:'done',5:'done',6:'done'};
  a.record.marks={};
  const reverse=quickTransfers([b],[a]).get('a');
  assert.deepEqual([...reverse.selected],[0,1,2,4]);
  assert.deepEqual([...reverse.review],[3]);
  b.record.marks[6]='later';
  assert.ok(!quickTransfers([b],[a]).get('a').selected.has(4));
});
test('mixed chapters and review writes respect incomplete collections and existing marks',()=>{
  const {collectionMatches,completionWrites}=require('./youtube-auto-chapters.user.js');
  const from=transferFixture(['11-12 (Банк данных 4/4 + Эссенция силы 1/1)'],[0]);
  const to=transferFixture(['Essence','Databank 1','Chest 1']);
  assert.deepEqual([...collectionMatches(from,to).result.keys()],[0]);
  const items=to.list.map(c=>({key:String(c.time),video:'v',seconds:c.time,original:c.name}));
  const storage={getItem:()=>JSON.stringify({marks:{0:'done',1:'later'}})};
  const plan=completionWrites(storage,'p:',items,new Set(),new Set(['0','1','2']));
  assert.deepEqual(JSON.parse(plan.changes[0].after).marks,{0:'done',1:'later',2:'later'});
});
test('only completed videos or explicit manual completion allow a whole transfer',()=>{
  const {transferComplete}=require('./youtube-auto-chapters.user.js');
  assert.equal(transferComplete(transferFixture([])),false);
  assert.equal(transferComplete(transferFixture(['a','b'],[0])),false);
  assert.equal(transferComplete(transferFixture(['a','b'],[1,0])),true);
  assert.equal(transferComplete({...transferFixture([]),manual:true}),true);
});
test('transfer ignores order, bare numbers, ambiguous names and missing parts of a chapter',()=>{
  const {transferMatches}=require('./youtube-auto-chapters.user.js');
  const source=transferFixture(['Chest #1 (Undercut Hair)','Chest #2','Databank #3 (The Path)','4 (Эссенция - "Стойкость")'],[0,1,3]);
  const target=transferFixture(['Сундук №2','Эссенция №7 (Стойкость)','Сундук №8 (Undercut Hair) и Банк данных №1 (The Path)']);
  assert.deepEqual([...transferMatches(source,target).keys()],[1]);
  source.record.marks[2]='done';
  assert.deepEqual([...transferMatches(source,target).keys()],[1,2]);
  source.list.push({name:'Chest #5 (Undercut Hair)',time:4});
  assert.deepEqual([...transferMatches(source,target).keys()],[1]);
  target.list.push({name:'Эссенция №8 (Стойкость)',time:3});
  assert.equal(transferMatches(source,target).size,0);
});

test('section editor keeps chapter times and scopes identical headings by their first timestamp',()=>{
  const {parse,sectionItems}=require('./youtube-auto-chapters.user.js');
  const chapters=parse('00:00 - Начало\nКОМНАТА ДВОЙСТВЕННОСТИ\n00:19 - 1 (Банк данных 1/1)\n01:26 - 2 (Сокровище 1/1)\nПАЛАТА РАЗУМА\n04:01 - Банк данных\nОПУСТОШЁННОЕ ПОСЕЛЕНИЕ\n39:36 - 1 (Сокровище 1/1)\nПАЛАТА РАЗУМА\n43:15 - Сундук');
  const keys=new WeakMap(),items=sectionItems(chapters,keys);
  assert.deepEqual(chapters.map(c=>keys.get(c)),[undefined,'0:19','0:19','4:01','39:36','43:15']);
  const text=items.map(i=>i.key+' '+i.original).join('\n');
  const prompt=translationRequest('sections',text);
  assert.ok(prompt.endsWith(text)&&prompt.includes('таймкод первой главы раздела'));
  assert.ok(!prompt.includes('[ГОТОВО]')&&!prompt.includes('Сундук'));
  const edits=parseLabels('04:01 Зал разума\n39:36 Поселение',items);
  assert.deepEqual([...edits],[['4:01','Зал разума'],['39:36','Поселение']]);
  assert.throws(()=>parseLabels('1:26 Ошибка',items));
  assert.deepEqual(sectionItems(parse('00:00 Start\n1:00 End')),[]);
});

test('AI completion marker is separate from the title, supports partial replies and validates all keys', () => {
  const rows=[{key:'0:10',original:'Chest 1'},{key:'1:35',original:'Treasure 2 & Chest 3'}];
  const done=new Set();
  const edits=parseLabels('00:10 Сундук 1 [ГОТОВО]\n1:35 [готово]',rows,done);
  assert.deepEqual([...edits],[['0:10','Сундук 1']]);
  assert.deepEqual([...done],['0:10','1:35']);
  assert.throws(()=>parseLabels('0:10 [ГОТОВО]\n00:10 Chest',rows,new Set()));
  assert.throws(()=>parseLabels('1:36 [ГОТОВО]',rows,new Set()));
  assert.throws(()=>parseLabels('T1 Сундук [ГОТОВО]',[{key:'T1',original:'Chest'}]));
  assert.throws(()=>parseLabels('0:10 Сундук [ГОТОВО] 1',rows,new Set()));
});

test('AI batch completion is idempotent and preserves notes, coverage and unmentioned chapters', () => {
  const {completionWrites}=require('./youtube-auto-chapters.user.js');
  const rows=['a','b'].map(video=>({video,seconds:10,time:'0:10',key:video+'@0:10',original:'Chest 1',initial:'Chest 1'}));
  const done=new Set();
  const edits=batchChanges(rows,'a@0:10 [ГОТОВО]\nb@0:10 Chest 1 [ГОТОВО]',done);
  assert.equal(edits.size,0);
  const data=new Map([['p:a',JSON.stringify({marks:{10:'later',20:'done'},notes:{10:'note'},coverage:[[1,3]],rewatchCoverage:{10:[[2,3]]}})]]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  const plan=completionWrites(storage,'p:',rows,done);
  assert.equal(plan.later,1);
  assert.equal(plan.preview.length,2);
  writeBatch(storage,plan.changes);
  const record=JSON.parse(data.get('p:a'));
  assert.deepEqual(record.marks,{10:'done',20:'done'});
  assert.equal(record.notes[10],'note');
  assert.deepEqual(record.coverage,[[1,3]]);
  assert.deepEqual(record.rewatchCoverage,{});
  assert.equal(completionWrites(storage,'p:',rows,done).changes.length,0);
});

test('photo prompts require evidence for every item and support non-translation tasks',()=>{
  const prompt=translationRequest('chapters','1:35 Treasure 2 & Chest 3',{task:'progress'});
  for(const word of ['[ГОТОВО]','ВСЕ','без перевода','скриншотам'])assert.ok(prompt.includes(word));
  assert.match(translationRequest('terms','T1 Chest',{task:'custom',instructions:'Исправь опечатки'}),/Исправь опечатки/);
  assert.ok(!translationRequest('videos','abc Video',{task:'short'}).includes('[ГОТОВО]'));
});

test('OCR queue accepts crops during a seek and releases room after the oldest job',async()=>{
  const {captionQueue}=require('./youtube-auto-chapters.user.js');
  const queue=captionQueue(2),events=[];
  let releaseFirst,releaseSecond;
  const first=new Promise(resolve=>{releaseFirst=resolve;});
  const second=new Promise(resolve=>{releaseSecond=resolve;});
  assert.equal(queue.add(async()=>{events.push(1);await first;}),undefined);
  const wait=queue.add(async()=>{events.push(2);await second;});
  await Promise.resolve();
  assert.equal(queue.size,2);
  assert.deepEqual(events,[1]);
  releaseFirst();await wait;
  assert.equal(queue.size,1);
  queue.add(()=>events.push(3));
  releaseSecond();await queue.finish();
  assert.deepEqual(events,[1,2,3]);
  assert.equal(queue.size,0);
});

test('template scans retain the first numbered caption and identify missing packages',()=>{
  const {mergeFrameDuplicates,captionGaps}=require('./youtube-auto-chapters.user.js');
  const list=[61,64,67,77,79,80,84,107,108].map((time,i)=>({
    time,title:'Package '+(i%2?'#':'№')+[1,1,2,2,3,3,3,5,5][i]
  }));
  const clean=mergeFrameDuplicates(list,undefined,true);
  assert.deepEqual(clean.map(c=>c.time),[61,67,79,107]);
  assert.deepEqual(captionGaps(clean),[{left:clean[2],right:clean[3],label:'package',first:4,last:4}]);
  assert.ok(mergeFrameDuplicates(list,t=>t===77,true).some(c=>c.time===77));
  assert.deepEqual(mergeFrameDuplicates(list),list);
  for(const title of ['Chest №5','Package №1','Package №100','Предмет 5','Package №5 (extra)']){
    assert.deepEqual(captionGaps([clean[2],{time:107,title}]),[]);
  }
});

test('sample bounds reserve digit space on both sides and stay inside the frame',()=>{
  const {captionBounds}=require('./youtube-auto-chapters.user.js');
  const box=[.3,.25,.25,.08];
  const [x,y,w,h]=captionBounds(box,1920,1080);
  assert.ok(x<.23&&x+w>.62);
  assert.equal(y,.25);assert.equal(h,.08);
  assert.deepEqual(box,[.3,.25,.25,.08]);
  assert.equal(captionBounds([0,0,.2,.08],1920,1080)[0],0);
  const right=captionBounds([.8,.4,.2,.1],1920,1080);
  assert.equal(right[0]+right[2],1);
});

test('a digit extending outside the original box is retained but distant background is ignored',()=>{
  const {sampleMask,sameCounter}=require('./youtube-auto-chapters.user.js');
  function overlay(extra,scenery){
    const w=180,h=40,data=new Uint8ClampedArray(w*h*4);
    for(let y=5;y<35;y++)for(let x=0;x<w;x++){
      if(x>=30&&x<110&&x%15<7||extra&&x>=113&&x<125||scenery&&x>153){
        data.fill(250,(y*w+x)*4,(y*w+x)*4+3);
      }
    }
    return sampleMask(data,[250,250,250],w,h,[24,110]);
  }
  assert.ok(!sameCounter(overlay(false,false),overlay(true,false)));
  assert.ok(sameCounter(overlay(true,false),overlay(true,true)));
});

test('template ink favours the white fill of thick dark outlined text',()=>{
  const {sampleInk}=require('./youtube-auto-chapters.user.js');
  const w=120,h=60,data=new Uint8ClampedArray(w*h*4).fill(87);
  for(let y=10;y<50;y++)for(let x=10;x<110;x++){
    const value=y>=15&&y<45&&x%20<10?250:10;
    data.fill(value,(y*w+x)*4,(y*w+x)*4+3);
  }
  assert.deepEqual(sampleInk(data,w,h),[250,250,250]);
});

test('one-second duplicate from region OCR keeps the original start and next boundary', () => {
  const {mergeFrameDuplicates,withIntro}=require('./youtube-auto-chapters.user.js');
  const caption='Force Tear (Fractured Dexterity)';
  const frames=[10,34,58,86,87,151,175,208].map(time=>({
    time,title:[86,87].includes(time)?caption:'Предмет '+time
  }));
  const clean=mergeFrameDuplicates(frames);
  assert.deepEqual(withIntro(clean).map(c=>c.time),[0,10,34,58,86,151,175,208]);
  assert.deepEqual(mergeFrameDuplicates(clean),clean);
  assert.deepEqual(mergeFrameDuplicates(frames,t=>t===87),frames);
  assert.equal(mergeFrameDuplicates([...frames,{time:209,title:'Другое'}]).at(-1).time,209);
  assert.equal(mergeFrameDuplicates([...frames,{time:218,title:caption}]).at(-1).time,218);
});

test('intro uses previous playback coverage and does not renumber collectibles', () => {
  const {withIntro,frameList,isWatched}=require('./youtube-auto-chapters.user.js');
  const saved=frameList('0:10 Банк данных №1\n0:35 Сундук №1',220);
  const list=withIntro(saved);
  assert.deepEqual(list[0],{time:0,title:'Начало',group:''});
  assert.deepEqual(list.slice(1),saved);
  assert.equal(saved[0].time,10);
  assert.equal(isWatched([[0,80.874]],0,list[1].time),true);
  assert.equal(isWatched([[10,80]],0,list[1].time),false);
  assert.deepEqual([...itemStats(list,jedi).keys()],['банк данных','сундук']);
  assert.equal(withIntro(list),list);
  assert.equal(withIntro([]).length,0);
  assert.equal(withIntro(saved.slice(0,1)).length,1);
});

test('caption OCR uses the item number and respects playlist terminology', () => {
  const {captionName} = require('./youtube-auto-chapters.user.js');
  const read = (text,profile=jedi)=>captionName({text,confidence:81},profile);
  assert.equal(read('#3\nPLAYER LOCATION\nDatabank #2 (Ancient Crypt) - Right after'),'Банк данных №2 (Ancient Crypt)');
  assert.equal(read('Chest #1 (Justice Grip) - In the first room'),'Сундук №1 (Justice Grip)');
  assert.equal(read('Chest #1 (Undercut\nHair) - Move left'),'Сундук №1 (Undercut Hair)');
  assert.equal(read('Chest #1 (Undercut'),'Сундук №1');
  assert.equal(read('Treasure #3 - (Jedha Scroll) - Turn left'),'Сокровище №3 (Jedha Scroll)');
  assert.equal(read('Treasure #12',guideProfile({types:'Клад = Treasure'})),'Клад №12');
  assert.equal(read('Сундук № 4'),'Сундук №4');
  assert.equal(read('14/15 СУНДУК 3/4'),'Сундук 3/4');
  assert.equal(read('14 / 15\nСУНДУК 3 / 4'),'Сундук 3/4');
  assert.equal(read('14/15'),'');
  assert.equal(read('CHEST 3/4',guideProfile({types:'Ящик = Chest'})),'Ящик 3/4');
  assert.deepEqual(itemTypes(read('СУНДУК 3/4'),jedi),['Сундук']);
  assert.deepEqual(itemTypes(read('Chest #1'),jedi),['Сундук']);
});

test('a selected overlay matches new numbers, rejects scenery and ignores edge noise',()=>{
  const {sampleInk,sampleMask,similarSample,sameCounter}=require('./youtube-auto-chapters.user.js');
  const w=160,h=40;
  function pixels(background,extra){
    const data=new Uint8ClampedArray(w*h*4).fill(background);
    for(let y=8;y<32;y++)for(let x=10;x<145;x++){
      if(x%16<6||extra&&x>129&&x<143&&y<16)data.set([0,217,5],4*(y*w+x));
    }
    return data;
  }
  const first=pixels(245,false),ink=sampleInk(first,w,h);
  const ref=sampleMask(first,ink,w,h),second=sampleMask(pixels(38,true),ink,w,h);
  const noise=pixels(38,false);
  noise.set([0,210,5],0);
  assert.ok(similarSample(ref,second));
  assert.ok(!sameCounter(ref,second));
  assert.ok(sameCounter(ref,sampleMask(noise,ink,w,h)));
  assert.ok(!similarSample(ref,sampleMask(new Uint8ClampedArray(w*h*4),ink,w,h)));
});

test('a changing red numerator next to green text creates a chapter',()=>{
  const {colorCounter,sameCounter}=require('./youtube-auto-chapters.user.js');
  function sample(change,caption=true){
    const data=new Uint8ClampedArray(480*108*4);
    for(let y=4;y<30;y++)for(let x=5;x<100;x++){
      if(x%16<7||change&&x>=24&&x<31&&y>12)data[(480*y+x)*4]=240;
    }
    if(caption)for(let y=4;y<22;y++)for(let x=108;x<210;x++){
      if(x%9<5)data[(480*y+x)*4+1]=200;
    }
    return colorCounter(data);
  }
  assert.equal(sample(false,false),null);
  assert.ok(sameCounter(sample(false),sample(false)));
  assert.ok(!sameCounter(sample(false),sample(true)));
});

test('one frame can name two collectibles with a shared completion mark', () => {
  const {captionName} = require('./youtube-auto-chapters.user.js');
  const read = text=>captionName({text,confidence:85},jedi);
  const title=read('Treasure #2 (Jedha Scroll) & Databank #3 (Map of the area)');
  assert.equal(title,'Сокровище №2 (Jedha Scroll) и Банк данных №3 (Map of the area)');
  assert.equal(read('Treasure #2 &\nDatabank #3'),'Сокровище №2 и Банк данных №3');
  assert.equal(read('Chest #1, Chest #1 & Chest #2'),'Сундук №1 и Сундук №2');
  const stats=itemStats([{title,done:true},{title:read('Treasure #3 - (Jedha Scroll)'),done:false}],jedi);
  assert.deepEqual([...stats.values()],[
    {label:'Сокровище',total:2,done:1},
    {label:'Банк данных',total:1,done:1}
  ]);
});

test('checking pairs also reads all eight saved placeholders without moving timestamps', () => {
  const {captionCandidates}=require('./youtube-auto-chapters.user.js');
  const known=new Set(jedi.types.values());
  const times=[10,35,60,77,95,137,166,188];
  const list=times.map((time,i)=>({time,title:'Предмет '+(i+1)}));
  assert.deepEqual(captionCandidates(list,known,true).map(c=>c.time),times);
  list[0].title='Моя глава';
  list[4].title='Сокровище №2 и Банк данных №3';
  list[5].title='Сокровище №3';
  assert.deepEqual(captionCandidates(list,known,true).map(c=>c.time),[35,60,77,95,137,166,188]);
  assert.deepEqual(captionCandidates(list,known,false).map(c=>c.time),[35,60,77,166,188]);
});

test('expanded captions preserve the item identity and category',()=>{
  const {extendsCaption}=require('./youtube-auto-chapters.user.js');
  const name='Сундук №1 (Undercut Hair)';
  assert.ok(extendsCaption('Сундук №1',name));
  assert.ok(!extendsCaption('Сундук №2',name));
  assert.ok(!extendsCaption('Сундук №1 и Сундук №2',name));
  assert.deepEqual(itemTypes(name+' и Сундук №2 (Justice Grip)',jedi),['Сундук','Сундук']);
});

test('unrelated screen text requires an explicit selection', () => {
  const {captionName} = require('./youtube-auto-chapters.user.js');
  const region={text:'Hidden passage',confidence:87};
  assert.equal(captionName(region,jedi),'');
  assert.equal(captionName(region,jedi,true),'Hidden passage');
  assert.equal(captionName({...region,confidence:12},jedi,true),'');
  assert.equal(captionName({text:'#3\nLEVEL A\n519 m',confidence:87},jedi),'');
});

test('frame markers require a blue background, a hash and a stable white number', () => {
  const {counterMask, sameCounter} = require('./youtube-auto-chapters.user.js');
  function sample(x,blue=true,hash=true) {
    const data=new Uint8ClampedArray(120*75*4);
    for(let i=0;i<120*75;i++){
      const col=i%120, row=Math.floor(i/120);
      const ink=row>28&&row<68&&((hash&&col>=20&&col<32)||(col>=x&&col<x+9));
      data.set(ink?[245,245,245,255]:blue?[47,109,196,255]:[33,40,52,255],4*i);
    }
    return counterMask(data);
  }
  assert.equal(sample(60,false),null);
  assert.equal(sample(60,true,false),null);
  assert.equal(sample(140),null);
  assert.ok(sameCounter(sample(60),sample(61)));
  assert.ok(!sameCounter(sample(60),sample(75)));
});

test('a stopped sample scan can restore one chapter and its cursor without saving a frame',()=>{
  const {frameDraft}=require('./youtube-auto-chapters.user.js');
  const data={duration:1828.241,cursor:111,template:[.2,.3,.4,.1],at:72.4,pending:true,text:'0:54 Предмет 1'};
  const restore=patch=>frameDraft(JSON.stringify({...data,...patch}),data.duration);
  assert.deepEqual(restore({}),data);
  assert.equal(restore({duration:990}),null);
  assert.equal(restore({cursor:2000}),null);
  assert.equal(restore({template:[0,0,0,0]}),null);
  assert.equal(restore({text:'0:54 Первый\n0:53 Второй'}),null);
  assert.equal(restore({text:''}).cursor,111);
  assert.equal(restore({text:'0:54 ПАКЕТ №1\n1:31 Предмет 2'}).pending,true);
});

test('edited frame chapters keep names and reject malformed or unordered timestamps', () => {
  const {frameList} = require('./youtube-auto-chapters.user.js');
  assert.deepEqual(frameList('0:02 Сундук #1\r\n\n1:00:02 Банк данных',3700), [
    {time:2,title:'Сундук #1',group:''},{time:3602,title:'Банк данных',group:''}
  ]);
  for(const text of ['0:00 A','0:01 A\n0:01 B','0:03 A\n0:02 B','0:00 A\n1:00 B','0:00 A\n0:60 B','0:00 A\n0:30']){
    assert.throws(()=>frameList(text,60));
  }
});

test('one AI line per item, partial import across videos preserves numbers and compound chapters', () => {
  const rows=['Intro','Essence 1','Treasure 7 & Essence 2','Essence 1/3'].map((initial,i)=>({
    video:i<2?'a':'b',time:String(i),initial,original:initial
  }));
  const terms=uniqueTerms(rows);
  assert.deepEqual(terms.map(t=>t.original),['Essence','Treasure']);
  const changes=termChanges(rows,terms,'T1 Эссенция');
  assert.equal(changes.get('a').get('1'),'Эссенция 1');
  assert.equal(changes.get('b').get('2'),'Treasure 7 & Эссенция 2');
  assert.equal(changes.get('b').get('3'),'Эссенция 1/3');
  assert.throws(()=>termChanges(rows,terms,'T3 Другой'));
  assert.throws(()=>termChanges(rows,terms,'T1 A\nT1 B'));
});

test('AI prompt includes the right keys, user glossary and unmodified input', () => {
  for (const [kind,key] of [['videos','abcdefghijk'],['chapters','0:00'],['batch','abcdefghijk@0:00']]) {
    const text=key+' Key 1/3';
    const prompt=translationRequest(kind,text,{context:'Game',instructions:'Моя версия',profile:guideProfile({types:'Ключ = Key'})});
    assert.ok(prompt.endsWith('\n'+text));
    for (const part of ['Game','Моя версия','key → Ключ','строк в ответе: 1',kind==='videos'?'ID видео':'таймкод'])assert.ok(prompt.includes(part));
  }
});

test('literal replacement preserves IDs and timestamps and handles special characters', () => {
  const text='Key+@0:00 Key+ 1 & key+ 2\nOther@0:00 Gem 1';
  assert.deepEqual(replaceTerm(text,'Key+','$&'),{count:1,value:'Key+@0:00 $& 1 & $& 2\nOther@0:00 Gem 1'});
  assert.throws(()=>replaceTerm(text,'','Руна'));
});

test('playlist edits handle reordered rows, unchanged aliases, omissions and resets', () => {
  const rows=['a','b','c','d'].map(video=>({key:video+'@0:00',video,time:'0:00',original:'Gem',initial:'Камень'}));
  const edits=batchChanges(rows,'b@0:00 Gem\na@0:00 Алмаз\nc@0:00 Камень');
  assert.equal(edits.size,2);
  assert.equal(edits.get('a').get('0:00'),'Алмаз');
  assert.deepEqual(applyNames({names:{'0:00':'Камень','1:00':'Ключ'}},edits.get('b')).names,{'1:00':'Ключ'});
  assert.throws(()=>batchChanges(rows,'a@0:00 X\nx@0:00 Y'));
  assert.throws(()=>batchChanges(rows,'a@0:00 X\na@0:00 Y'));
});

test('batch validates versions and rolls back a partially written update', () => {
  const db=new Map([['a','old']]);
  const storage={getItem:k=>db.get(k)??null,removeItem:k=>db.delete(k),
    setItem(k,v){if(k==='c')throw Error('quota');db.set(k,v);}};
  const batch=['a','b','c'].map(key=>({key,before:storage.getItem(key),after:'new'}));
  assert.throws(()=>writeBatch(storage,batch),/quota/);
  assert.deepEqual([...db],[['a','old']]);
  db.set('b','other tab');
  assert.throws(()=>writeBatch(storage,batch),/вкладке/);
  assert.equal(db.get('b'),'other tab');
});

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
