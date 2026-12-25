import { productLink } from './motionProducts.mjs';

// Only canonical public detail paths. Rebuild the destination using literal
// origins and validated identifiers, dropping tracking, fragments and shares.
export function publicSource(input) {
  if (typeof input!=='string' || input.length>1024) return null;
  const link=productLink(input.trim());
  if(!link) return null;
  const u=new URL(link);
  const host=u.hostname.replace(/^www\./,'');
  const path=u.pathname.replace(/\/$/,'');
  const product=url=>({url,kind:'product'});
  const post=url=>({url,kind:'post'});
  let m;
  if(host==='amazon.com' && (m=path.match(/^\/(?:[\w-]+\/)?(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/ref=[\w-]+)?$/i)))
    return product('https://www.amazon.com/dp/'+m[1].toUpperCase());
  if(host==='ebay.com' && (m=path.match(/^\/itm\/(?:[\w-]+\/)?(\d{9,15})$/)))
    return product('https://www.ebay.com/itm/'+m[1]);
  if(host==='etsy.com' && (m=path.match(/^\/(?:[a-z]{2}\/)?listing\/(\d{4,16})(\/[\w-]+)?$/)))
    return product('https://www.etsy.com/listing/'+m[1]+(m[2]||''));
  if((host==='tiktok.com'||host==='shop.tiktok.com') && (m=path.match(/^\/(?:shop\/)?(?:pdp|view\/product)\/(?:[\w-]+\/)?(\d{8,24})$/)))
    return product('https://www.tiktok.com/view/product/'+m[1]);
  if(host==='mercadolibre.com.mx' && (m=path.match(/^\/(?:[\w-]+\/)?p\/(MLM\d{5,18})$/)))
    return product('https://www.mercadolibre.com.mx/p/'+m[1]);
  if((host==='twitter.com'||host==='x.com') && (m=path.match(/^\/(\w{1,15})\/status\/(\d{4,22})$/)))
    return post('https://x.com/'+m[1]+'/status/'+m[2]);
  if(host==='linkedin.com' && (m=path.match(/^\/posts\/([\w-]{1,200}-activity-\d{8,22}[-\w]*)$/)))
    return post('https://www.linkedin.com/posts/'+m[1]);
  if(host==='soundcloud.com' && (m=path.match(/^\/([\w-]{1,100})\/([\w-]{1,160})$/)))
    return post('https://soundcloud.com/'+m[1]+'/'+m[2]);
  return null;
}

function plain(str,max){
  return str.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#x27);/gi,entity=>({
    amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'",'#x27':"'",
  })[entity.toLowerCase().slice(1,-1)]).replace(/<[^<>]{0,500}>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
}

// Extract only text fields. Never load embeds, media, scripts or secondary URLs.
export function pageDetails(html,source){
  const tags=new Map();
  for(const [tag] of html.matchAll(/<meta\s[^<>]{1,4096}>/gi)){
    const attrs=new Map();
    for(const [,key,,value] of tag.matchAll(/\s(property|name|content)\s*=\s*(["'])(.*?)\2/gi))
      attrs.set(key.toLowerCase(),value);
    const name=(attrs.get('property')||attrs.get('name')||'').toLowerCase();
    if(name && attrs.has('content') && !tags.has(name))tags.set(name,attrs.get('content'));
  }
  const title=plain(tags.get('og:title')||tags.get('twitter:title')||'',100);
  const description=plain(tags.get('og:description')||tags.get('twitter:description')||tags.get('description')||'',320);
  if(!title || /captcha|access denied|robot check|just a moment|sign in|log in/i.test(title))throw Error('no_details');
  const amount=tags.get('product:price:amount'),currency=tags.get('product:price:currency');
  const price=source.kind==='product' && /^\d{1,12}(\.\d{1,2})?$/.test(amount) && /^[A-Z]{3}$/.test(currency) ? currency+' '+amount : '';
  return {...source,title,description,price,sku:'',variant:''};
}
