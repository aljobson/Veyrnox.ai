import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSeries, parseWords, glyphsAt, barsFor, graphicKeys } from '../app/veyrnox/_lib/motionGraphics.mjs';
import { findKit } from '../app/veyrnox/_lib/projectKits.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { readFileSync } from 'node:fs';

test('CSV and TSV preserve labels and supplied precision',()=>{
  const csv=parseSeries('\uFEFFLabel,Value\r\n"North, East","-10.05"\r\n"West ""A""",+2.010');
  assert.deepEqual(csv,[{name:'North, East',text:'-10.05',value:-10.05},{name:'West "A"',text:'+2.010',value:2.01}]);
  assert.equal(parseSeries('Peach\t0\nFig\t2')[1].name,'Fig');
  for(const invalid of ['A,1','A,1\na,2','A,1\nB,1e3','A,1\nB,2,3','A,1\nB,=5+4',
    'A,1\nB,NaN','A,1\nB,','A,1\nB,0.12345','A,1\nB,100000000',
    Array.from({length:9},(_,i)=>i+',0').join('\n'),'A'.repeat(18000)+',1\nB,2']){
    assert.equal(parseSeries(invalid),null);
  }
});
test('chart geometry uses zero, exact ratios, negative values, ties and all-zero data',()=>{
  const series=parseSeries('North,-10\nEast,0\nSouth,30\nWest,30');
  assert.ok(barsFor(series,0).every(row=>row.zero===row.end));
  const final=barsFor(series,8);
  assert.deepEqual(final.map(row=>row.end),[0,.25,1,1]);
  assert.deepEqual(final.map(row=>row.peak),[false,false,true,true]);
  assert.equal(final[0].zero,.25);
  assert.ok(barsFor(parseSeries('A,0\nB,0'),8).every(row=>row.end===0));
  assert.deepEqual(barsFor(parseSeries('A,-20\nB,-10'),8).map(row=>row.end),[0,.5]);
});
test('letters animate independently without separating accents or compound emoji',()=>{
  const words=parseWords('Cafe\u0301\nStretch\n🧑‍🎨');
  assert.equal(words[0].length,4);
  const chars=glyphsAt(words,.3);
  assert.ok(chars[0].opacity>chars[3].opacity && chars[0].dy<chars[3].dy);
  assert.equal(glyphsAt(words,7).length,1);
  assert.equal(parseWords('One\n\nThree'),null);
});
test('graphics use reviewed films for the correct three-step plans',()=>{
  for(const key of graphicKeys){
    const kit=findKit(key);
    assert.equal(kit.filmSeconds,3);
    assert.equal(kit.steps.length,3);
    const path=motionMedia(kit.preview);
    assert.equal(path,'/motion-previews/film-'+key);
    for(const ext of ['mp4','jpg']){
      assert.ok(readFileSync(new URL('../public'+path+'.'+ext,import.meta.url)).length>1000);
    }
  }
});
