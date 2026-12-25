import { projectArchive } from './projectArchive.mjs';
import { productProject } from './motionProducts.mjs';
import { motionTemplates, startMotion, shotPrompt } from './motionTemplates.mjs';

export const plans = ["product","testimonial","unboxing","comparison","tutorial","property","fashion","dish","beauty","travel","story","explain","documentary","trailer","interview","podcast","event","sport","lesson","article","pitch","screen","studio","seasonal"];
export const additionalPlans = ["benefit","challenge","mission","tv","launchSeries","behind","shopDrama","outro","tour","atHome","stageRoom","accessories","clothes","beautyMacro","ingredientsSet","pouring","listing","flat","ghost","package","hover","comparisonAd","hands","pair","catalogue","material","businessPitch","guideBuild","gameWalk","firstPerson","vlog","family","couple","pet","romantic","questStory","fantasy","suspense","children","fable","gameLaunch","tease","stop","draw","anime","stick","cinema3d","stats","scienceDemo","chart","markAnim","typeAnim","clay","board","quizGame","sports","celebrate","socialIntro","socialEnd","faceless","performance","instrument","visualize","narrative","petCast"];
export const treatments = ['realFrame','drawnFrame','clayFrame','dimensionalFrame','graphicFrame'];
export function planTreatment(id) {
  if (['anime','stick','draw','children'].includes(id)) return 'drawnFrame';
  if (['clay','stop'].includes(id)) return 'clayFrame';
  if (['cinema3d','gameLaunch','fable'].includes(id)) return 'dimensionalFrame';
  if (['typeAnim','stats','chart','board','visualize','markAnim'].includes(id)) return 'graphicFrame';
  return 'realFrame';
}
export const elements = ['person','place','prop','style','productDetail','talentDetail'];
export const sizes = {
  poster:[1800,2700], flyer:[1540,2178], menu:[1200,2400], invite:[1500,2100], business:[1050,600],
  storySize:[1080,1920], coverSize:[1640,624], bannerSize:[1584,396], squareSize:[1080,1080],
  portraitSize:[1080,1350], thumb:[1280,720], profileSize:[800,800],
};
export const transitions = ['wipe','fade','cut'];
export const positions = ['lower','middle','upper'];

export function storyboard(script, steps, subject) {
  const lines = script.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if (lines.length > 8 || lines.some(line=>line.length>100)) return null;
  const count = lines.length || steps.length;
  return Array.from({length:count}, (_,i) => {
    const stage = steps[Math.round((steps.length-1)*i/Math.max(count-1,1))];
    const text = lines[i] || '';
    return {
      title: text ? '' : (i === 0 ? subject.slice(0,60) : ''),
      line: text,
      step: [stage, text].filter(Boolean).join('. ').slice(0,200),
    };
  });
}

// Keep variant exports separate. Do not inherit another SKU's subtitles or private notes.
export function productArchive(items, project) {
  const files = {};
  const starter = startMotion(motionTemplates.find(item=>item.id === project.template));
  for (const [i, item] of items.entries()) {
    const draft = { version: 1, template:project.template, brand:project.brand, ratio:project.ratio,
      accent:project.accent, seconds:project.seconds, ...productProject(item,{...starter, brand:project.brand}) };
    const folder = String(i+1).padStart(3,'0');
    files[folder+'/project.json'] = JSON.stringify(draft,null,2);
    files[folder+'/shots.txt'] = draft.scenes.map((_,n)=>shotPrompt(draft,n)).join('\n\n');
  }
  return new Blob([projectArchive('veyrnox-products',files)],{type:'application/zip'});
}

export function savedDetails(rows) {
  if (!Array.isArray(rows) || rows.length>50) return null;
  const result = [];
  for (const row of rows) {
    if (!row || typeof row.name !== 'string' || !row.name.trim() || row.name.length>60 || !row.details) return null;
    const details = {};
    for (const id of elements) {
      const text=row.details[id];
      if (text===undefined) continue;
      if (typeof text !== 'string' || text.length>100) return null;
      if (text.trim()) details[id]=text.trim();
    }
    if (!Object.values(details).length) return null;
    result.push({name:row.name,details});
  }
  return result;
}

// Extract verbatim beats, retaining the first and last. Review before applying.
export function articleBeats(text) {
  const lines = text.slice(0,50000).trim().split(/\n+|(?<=[.!?。！？])\s+/u)
    .map(line=>line.trim()).filter(Boolean);
  const chunks = [];
  for (const line of lines) {
    let rest = line;
    while (rest.length>100) {
      let cut = rest.lastIndexOf(' ',100);
      if (cut<40) cut = /[\uD800-\uDBFF]/.test(rest[99]) ? 99 : 100;
      chunks.push(rest.slice(0,cut));
      rest=rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  }
  return (chunks.length<=8 ? chunks : Array.from({length:8},(_,i)=>chunks[Math.round(i*(chunks.length-1)/7)])).join('\n');
}
