import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript'),jsx=require('react/jsx-runtime');
const copy=(await import('../lib/i18n/messages/app/en/credits-subscription.mjs')).default;
const charts=await import('../app/veyrnox/_lib/adminCharts.mjs');
const hooks={useState:v=>[v,()=>{}],useRef:v=>({current:v}),useCallback:v=>v,useEffect(){},useId:()=>'id'};
const compile=(file,dependency)=>{const m={exports:{}};new Function('require','exports',ts.transpileModule(readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(dependency,m.exports);return m.exports;};
function nodes(tree){if(Array.isArray(tree))return tree.flatMap(nodes);if(!tree||typeof tree!=='object')return[];if(typeof tree.type==='function')return nodes(tree.type(tree.props));return[tree,...nodes(tree.props?.children)];}
function text(tree){if(Array.isArray(tree))return tree.map(text).join(' ');if(typeof tree==='string')return tree;if(tree&&typeof tree==='object')return text(tree.props?.children);return'';}
const panel=compile('app/veyrnox/app/admin/_components/AdminPanel.js',id=>id==='react'?hooks:id==='react/jsx-runtime'?jsx:{});
const chartPart=(file,extra={})=>compile('app/veyrnox/app/admin/_components/'+file+'.js',id=>id==='react'?hooks:id==='react/jsx-runtime'?jsx:id.endsWith('adminCharts.mjs')?charts:extra);
const chartCard=chartPart('ChartCard'),dayChart=chartPart('DayChart',chartCard);
function render(name,data,offline=false,DayChart=dayChart.DayChart){
 const page=compile('app/veyrnox/app/admin/'+name+'/page.js',id=>{
  if(id==='react')return hooks;if(id==='react/jsx-runtime')return jsx;
  if(id.endsWith('adminCharts.mjs'))return charts;if(id.endsWith('/ChartCard'))return chartCard;if(id.endsWith('/DayChart'))return{DayChart};
  if(id.endsWith('NavBar'))return{AppNav:()=>jsx.jsx('header',{})};if(id.endsWith('/Main'))return{Main:({children})=>jsx.jsx('main',{children})};
  if(id.endsWith('AdminPanel'))return{...panel,AdminPanel:({children})=>children(data,()=>{},offline)};
  if(id.endsWith('useAdminMutation'))return{useAdminMutation:()=>({save(){},pending:false,error:'',message:''})};
  if(id.endsWith('credits-subscription.mjs'))return{default:copy};throw Error(id);
 });return nodes(page.default());
}
test('new admin pages render exactly one main and readable empty states',()=>{
 for(const [name,data,label]of [
  ['plans',{permissions:['plans.read'],plans:[],packs:[],history:[]},'Subscription plans'],
  ['traffic',{telemetry:false,window_days:30,days:[],paths:[],countries:[],devices:[],referrers:[]},'Telemetry off'],
  ['support',{permissions:['support'],tickets:[],intake:false,next:null},'No tickets'],
 ]){const n=render(name,data);assert.equal(n.filter(x=>x.type==='main').length,1);assert.ok(n.some(x=>text(x).includes(label)));}
});
test('Traffic says when stored views are hidden, and only claims nothing was recorded when that is so',()=>{
 const data={telemetry:true,window_days:7,days:[],paths:[],countries:[],devices:[],referrers:[]};
 const said=extra=>render('traffic',{...data,...extra}).map(text).join(' ');
 assert.match(said({small_hidden:false}),/Nothing recorded in this period/);
 assert.match(said({}),/Nothing recorded in this period/,'before the figures migration the reply has no small_hidden');
 assert.match(said({}),/A count under 5 is left out here and marked in the table/,'a missing bar must not read as no views');
 const hidden=said({small_hidden:true});
 assert.doesNotMatch(hidden,/Nothing recorded|No records/);
 assert.match(hidden,/No day has 5 views from bots or 5 from everyone else yet/);assert.match(hidden,/hidden for privacy/);
});
test('Traffic shows bots and everyone else apart, and marks a hidden count instead of calling it none',()=>{
 const today=new Date().toISOString().slice(0,10),data={telemetry:true,window_days:1,paths:[],countries:[],devices:[],referrers:[]};
 const daily=days=>{const seen=[];render('traffic',{...data,days},false,props=>{seen.push(props);return null;});return seen[0];};
 const split=daily([{day:today,views:512,bots:512,others:null}]);
 assert.deepEqual(split.series.map(s=>s.label),['Bots','Everyone else']);
 const [before,now]=split.rows,shown=row=>split.series.map(s=>split.format(row[s.key]));
 assert.deepEqual(shown(now),['512','<5']);
 assert.deepEqual(shown(before),['0','0'],'a day with nothing stored is none');
 assert.deepEqual(daily([{day:today,views:9}]).series.map(s=>s.label),['Page views'],'before migration 0765 the reply has one figure');
});
test('Traffic says the lists leave bots out, and tells hidden visits from none',()=>{
 const data={telemetry:true,window_days:1,days:[],paths:[],countries:[],devices:[],referrers:[],small_hidden:true};
 const said=extra=>render('traffic',{...data,...extra}).map(text).join(' ');
 assert.match(said({others_hidden:true}),/The lists below leave bots out/);assert.match(said({others_hidden:true}),/hidden for privacy/);
 const none=said({others_hidden:false});
 assert.match(none,/No views in this period, leaving bots out/);assert.doesNotMatch(none,/Every group is still under 5|Nothing recorded|No records/,'only bot views are hidden, so nothing else is');
 assert.doesNotMatch(said({}),/The lists below leave bots out|No views in this period, leaving bots out/,'before migration 0766 the lists still count bots');
});
test('finance sees no availability controls; owner writes are disabled offline and retired rows are not options',()=>{
 const data={plans:[],packs:[{id:'web-209',editable:true},{id:'web-100',editable:false}],history:[],permissions:['plans.read']};
 assert.equal(render('plans',data).filter(n=>n.type==='form').length,0);
 const owner=render('plans',{...data,permissions:['plans.read','plans.write']},true);
 assert.equal(owner.filter(n=>n.type==='form').length,1);
 assert.ok(!owner.some(n=>n.type==='option'&&text(n)==='web-100'));
 assert.ok(owner.some(n=>n.type==='button'&&text(n)==='Save pack availability'&&n.props.disabled));
});
test('a chart measures the element on screen, also after its table view replaced it',()=>{
 const seen=[],before=globalThis.ResizeObserver;
 globalThis.ResizeObserver=class{observe(node){this.node=node;seen.push('watch '+node);}disconnect(){seen.push('stop '+this.node);}};
 try{
  const row={day:'2026-12-26',made:3},tree=nodes(dayChart.DayChart({title:'Creations',rows:[row],series:[{key:'made',label:'Made',tone:'mint'}]}));
  const watch=tree.find(n=>n.props['aria-roledescription']==='chart').props.ref;
  watch('first')();watch('second');
  assert.deepEqual(seen,['watch first','stop first','watch second']);
 }finally{globalThis.ResizeObserver=before;}
});
const passes=({children})=>children??null;
const adminParts=(state={})=>id=>{
 if(id==='react')return hooks;if(id==='react/jsx-runtime')return jsx;
 if(id==='next/link')return{default:'a',__esModule:true};
 if(id.endsWith('/MfaPanel'))return{MfaPanel:'mfa-panel'};if(id.endsWith('/AccountBoundary'))return{AccountBoundary:passes};
 return{Chip:'span',AdminTabs:'admin-tabs',adminMetricsState:()=>'error',...state};
};
function frame(name,loaded){
 let call=0;
 const parts=id=>id==='react'?{...hooks,useState:v=>[call++===0?loaded:v===true?false:v,()=>{}]}:adminParts()(id);
 const {AdminPanel}=compile('app/veyrnox/app/admin/_components/AdminPanel.js',parts);
 const page=compile('app/veyrnox/app/admin/'+name+'/page.js',id=>{
  if(id==='react')return hooks;if(id==='react/jsx-runtime')return jsx;
  if(id.endsWith('AdminPanel'))return{...panel,AdminPanel:props=>jsx.jsx(AdminPanel,{...props,children:()=>jsx.jsx('page-content',{})})};
  if(id.endsWith('adminCharts.mjs'))return charts;
  return{AppNav:'header',Main:passes,default:copy};
 });
 return nodes(page.default()).map(n=>n.type).filter(type=>['mfa-panel','page-content'].includes(type));
}
test('pages that only show figures put them above the sign-in box; pages that save changes keep it first',()=>{
 for(const name of ['payments','traffic','endpoints','affiliates'])assert.deepEqual(frame(name,{}),['page-content','mfa-panel'],name);
 for(const name of ['switches','plans','roles','support'])assert.deepEqual(frame(name,{}),['mfa-panel','page-content'],name);
});
function customers(lookup,ledger){
 let call=0;
 const page=compile('app/veyrnox/app/admin/users/page.js',id=>{
  if(id==='react')return{...hooks,useState:v=>[[v,lookup,ledger][call++]??v,()=>{}]};if(id==='react/jsx-runtime')return jsx;
  return{...adminParts()(id),AppNav:'header',Main:passes,Button:'button',useSearchParams:()=>new URLSearchParams(),adminUserHandoff:()=>'',CustomerList:'customer-list',isUuid:()=>false};
 });
 return nodes(page.default());
}
test('the customers page puts the search and the list above the sign-in box',()=>{
 const order=customers(null,null).map(n=>n.type).filter(type=>['form','customer-list','mfa-panel'].includes(type));
 assert.deepEqual(order,['form','customer-list','mfa-panel']);
});
test('an open account keeps the sign-in box straight after the credit forms, before the long history',()=>{
 const user={id:'u1',email:'a@example.invalid',created_at:'2026-12-01T00:00:00Z',takedowns:0,warnings:0};
 const ledger={balance:{balance:10,free_balance:0,subscription_balance:0},entries:[],actions:[]};
 const order=customers({user},ledger).map(n=>n.type==='mfa-panel'?'sign-in':['button','h2','h3'].includes(n.type)?text(n).trim():'')
  .filter(label=>['sign-in','Grant credits','Take back credits','Ledger, newest first','Account actions'].includes(label));
 assert.deepEqual(order,['Grant credits','Take back credits','sign-in','Ledger, newest first','Account actions']);
});
