// Storefront data is untrusted text. Never insert imported markup into the DOM.
function plain(value, size) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, size);
}

export function productLink(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
    u.hash = '';
    u.search = '';
    return u.href.slice(0, 1024);
  } catch { return ''; }
}

export function storeEndpoint(url, allowedHosts = '') {
  const clean = productLink(url);
  if (!clean) return null;
  const { hostname, pathname } = new URL(clean);
  // Select the destination from operator configuration, never from the submitted link.
  const shop = allowedHosts.split(',').map(host => host.trim().toLowerCase()).find(host => host === hostname);
  if (!shop || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/.test(shop)) return null;
  const path = pathname.match(/^\/(?:collections\/[\w-]+\/)?products\/([\w-]+)(?:\.js|\.json)?\/?$/);
  return path ? 'https://' + shop + '/products/' + path[1] + '.js' : null;
}

function csvRows(text) {
  const records = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n';
    if (quoted && c === '"' && text[i+1] === '"') { field += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && [',', '\n', '\r'].includes(c)) {
      row.push(field.trim());
      field = '';
      if (row.length > 300) throw Error('columns');
      if (c !== ',') {
        if (row.some(Boolean)) records.push(row);
        row = [];
        if (records.length > 501) throw Error('rows');
      }
    } else field += c;
  }
  if (quoted || records.length < 2) throw Error('csv');
  const keys = records.shift().map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));
  let previous;
  return records.map(values => {
    const item = Object.fromEntries(keys.map((k,i) => [k, values[i] || '']));
    if (!item.title && item.handle && previous?.handle === item.handle) {
      if (!item.variantsku && !item.option1value) return {};
      item.title = previous.title;
      item.bodyhtml ||= previous.bodyhtml;
    }
    previous = item;
    return item;
  });
}

export function readProducts(input, source = '') {
  let data = input;
  if (typeof input === 'string') {
    const text = input.trim();
    if (text.startsWith('<')) {
      data = [];
      for (const match of text.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
          const parsed = JSON.parse(match[1]);
          data.push(...[].concat(parsed['@graph'] || parsed).filter(item => [].concat(item?.['@type']).includes('Product')));
        } catch { /* Skip unrelated structured data. */ }
      }
    } else data = /^[{[]/.test(text) ? JSON.parse(text) : csvRows(text);
  }
  const items = [].concat(data?.products || data?.product || data);
  if (items.length > 500) throw Error('size');
  const rows = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const title = plain(item.title || item.name, 100);
    if (!title) continue;
    const variants = item.variants?.length ? item.variants : [].concat(item.offers || {});
    for (const variant of variants) {
      if (rows.length >= 500) throw Error('size');
      const option = plain(variant.title || variant.name || item.option1value, 48);
      const sku = plain(variant.sku || item.variantsku || item.sku, 80);
      const price = variant.price ?? item.variantprice ?? item.regularprice ?? item.price;
      const cents = variant.price_cents ?? item.price_cents ?? (source && Number.isInteger(price) ? price : null);
      const amount = cents != null ? (Number(cents) / 100).toFixed(2) : plain(price, 20);
      rows.push({
        title, sku, variant: option === 'Default Title' ? '' : option,
        description: plain(item.description || item.body_html || item.bodyhtml || item.shortdescription, 320),
        url: productLink(source || item.product_url || item.producturl || item.url || variant.url),
        price: /^\d+(\.\d{1,2})?$/.test(amount) ? [plain(item.currency || variant.priceCurrency, 3), amount].filter(Boolean).join(' ') : '',
      });
    }
  }
  if (!rows.length) throw Error('empty');
  return rows;
}

export function productProject(product, project) {
  const subject = [product.title, product.variant].filter(Boolean).join(' · ').slice(0,160);
  return {
    subject,
    product: { sku: product.sku, url: product.url },
    footage: false,
    direction: [product.description, 'Show the same product in every scene. Preserve colour, shape and materials. Add no claims.'].filter(Boolean).join(' '),
    scenes: project.scenes.map((scene,i) => ({
      ...scene,
      title: (i === 0 ? product.title : i === project.scenes.length-1 ? project.brand : product.variant || product.title).slice(0,60),
      line: i === 0 ? product.price : '',
    })),
  };
}
