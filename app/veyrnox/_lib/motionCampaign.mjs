import { projectArchive } from './projectArchive.mjs';
import { shotPrompt } from './motionTemplates.mjs';

export const campaignFormats = ["9:16","9:16","1:1","4:5","2:3","16:9","4:3"];
export const sequences = [
  ["Bring the item into view","Demonstrate how it works","Hold the most useful detail","Close on the complete item"],
  ["An adult creator introduces the item","Show it in an everyday setting","Demonstrate one verified benefit","Return to the creator and product"],
  ["Start close to the reference photograph","Pull back to reveal the silhouette","Move slowly across its finish","Settle on a still hero shot"],
  ["Open on the main purchase","Introduce its matching accessory","Demonstrate the pair in use","Arrange both products side by side"],
  ["Reveal the featured product","Show the offer item in use","Leave room for the verified price and conditions","Leave room for the redemption instructions"],
  ["Open on a restrained seasonal display","Move through the featured collection","Spotlight the selected offer","Hold on a simple closing shelf"],
  ["Introduce the sealed package","Show packaging details without inventing claims","Display its size beside a familiar object","End on the label with room for a disclaimer"],
  ["Show the complete outfit on an adult","Track the fit as the wearer turns","Cut to a seam or fastening","Show the garment in natural motion"],
  ["Reveal the room from the doorway","Show the item at true scale","Move in on the material and joinery","Return to a complete room view"],
  ["Catch one edge of light","Turn slowly to reveal the setting","Study the stone or metal up close","Settle on the piece in its box"],
  ["Show a calm pet beside the product","An adult demonstrates setup","Show safe supervised use","Frame the pet at rest nearby"],
  ["Set out the products in order","Show a small amount on a hand","Capture the texture without result claims","Arrange the routine in one final frame"],
  ["Show the product alone in a bright room","An adult demonstrates one feature","Move close to the materials","Return to a calm product view"],
  ["Introduce the learning goal","Show the instructor at work","Demonstrate a lesson with approved materials","Leave space for enrolment details"],
  ["Show the main ingredients","Follow preparation or pouring","Bring the camera close to the finished texture","Present the serving at table"],
  ["Open with a steady exterior shot","Walk through the main living space","Highlight an authentic architectural detail","Finish with a view from the property"],
  ["Reveal the item","Show its first useful feature","Demonstrate another approved feature","End on the full product in context"],
];

export function campaignDraft(project,copy,angle,format) {
  const {version,template,brand,accent,seconds}=project;
  const subject=copy.product.trim().slice(0,160);
  const lines=[copy.hook,copy.detail,copy.offer,copy.action];
  const scenes=sequences[angle].map((step,i)=>({
    step, title:i===0?subject.slice(0,60):i===3?brand:'', line:lines[i].trim().slice(0,100),
    position:format<2?'middle':'lower',
    camera:{move:(format===1?['whip','push','right','still']:['push','right','still','pull'])[i]},
  }));
  return { version,template,brand,accent,seconds,subject,scenes,ratio:campaignFormats[format],footage:false,
    direction:['Keep product appearance consistent. Use only the supplied facts. Leave space for overlay text.',
      copy.detail.trim(),format===0?'Compose centrally with extra headroom for a story.':format===1?'Use tight framing with an immediate close-up for a vertical feed.':'Keep the item clear of the bottom third.'].filter(Boolean).join(' ') };
}

export function campaignPack(project,copy,angle){
  const files={};
  campaignFormats.forEach((ratio,format)=>{
    const name=String(format+1)+'-'+ratio.replace(':','x');
    const draft=campaignDraft(project,copy,angle,format);
    files[name+'/project.json']=JSON.stringify(draft,null,2);
    files[name+'/shots.txt']=draft.scenes.map((_,i)=>shotPrompt(draft,i)).join('\n\n');
  });
  return new Blob([projectArchive('veyrnox-campaign',files)],{type:'application/zip'});
}
