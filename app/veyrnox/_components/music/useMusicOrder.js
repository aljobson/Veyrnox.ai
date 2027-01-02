'use client';

import { useEffect, useRef, useState } from 'react';
import { getStoredUserId } from '../../../lib/authClient';
import { MUSIC_ORDER_WORDS } from '../../_lib/chatLocal';
import { gatewayFetch } from '../../_lib/gateway';

// The one paid order of a song tool or of Chat (ADR-0374 amendments 2 and 3). Its key comes from its price, so sending it
// again never charges twice. This browser keeps it until the server turns it down or an open window has shown it accepted.
const ORDER = 'veyrnox_music_order_v1:';
// Typed 503 refusals: nothing was bought. Any other server failure may come after the charge.
const REFUSALS_503 = new Set(['plan_unavailable', 'model_unavailable', 'format_unavailable', 'provider_admission_paused', 'music_unavailable']);
// Refusals after which the same price can never be bought. An order sent twice may still be bought by its other request, so
// only these end it.
const DEAD_PRICE = new Set(['quote_expired', 'quote_stale', 'revision_conflict', 'source_changed', 'not_found']);
const NOT_SENT = new Error('order_not_sent');

const turnedDown = ({ status, code }) => (status === 503 ? REFUSALS_503.has(code)
  : status >= 400 && status < 500 && !['account_changed', 'gateway_error'].includes(code));

function read(id) {
  try {
    const order = JSON.parse(localStorage.getItem(ORDER + id));
    return order && { ...order, text: localStorage.getItem(MUSIC_ORDER_WORDS + id) };
  } catch { return null; }
}

function keep(id, { text, ...order }) {
  localStorage.setItem(MUSIC_ORDER_WORDS + id, text || '');
  localStorage.setItem(ORDER + id, JSON.stringify(order));
}

export function useMusicOrder({ tool, songId, path, body }) {
  const [account] = useState(getStoredUserId);
  const id = `${account}:${tool}:${songId}`;
  const [lost, setLost] = useState(() => read(id));
  const [notSent, setNotSent] = useState('');
  const sentPrices = useRef([]);
  const windowOpen = useRef(true);
  const notice = useRef(null);
  useEffect(() => {
    windowOpen.current = true;
    return () => { windowOpen.current = false; };
  }, []);
  // The notice and the form replace each other, and the button is off while an order is sent. Both leave the keyboard nowhere.
  useEffect(() => { notice.current?.focus(); }, [lost, notSent]);

  function forget(order) {
    if (read(id)?.quoteId === order.quoteId) {
      localStorage.removeItem(ORDER + id);
      localStorage.removeItem(MUSIC_ORDER_WORDS + id);
    }
    setLost(null);
  }

  // An order this browser no longer keeps was bought, refused or given up meanwhile. `waiting` is what it keeps now.
  function settledElsewhere(waiting) {
    setLost(waiting);
    if (!waiting) setNotSent('app.music.suno.order.gone');
    return null;
  }

  /** The accepted order, or null when there is none yet: the notice says why. */
  async function send(quote, text) {
    const order = lost ? { ...lost, repeated: true }
      : { quoteId: quote.quote_id, credits: quote.total_credits, text, at: Date.now(), repeated: sentPrices.current.includes(quote.quote_id) };
    let sent = false;
    setNotSent('');
    try {
      const accepted = await gatewayFetch(path, {
        method: 'POST',
        body: JSON.stringify({ ...body, quote_id: order.quoteId, idempotency_key: `${tool}.${order.quoteId}` }),
        beforeSend() {
          if (getStoredUserId() !== account) { setNotSent('app.projects.sessionChanged'); throw NOT_SENT; }
          const waiting = read(id);
          if (waiting ? waiting.quoteId !== order.quoteId : lost) { settledElsewhere(waiting); throw NOT_SENT; }
          try { keep(id, order); } catch { setNotSent('app.music.video.err.storage_blocked'); throw NOT_SENT; }
          sentPrices.current = [...sentPrices.current, order.quoteId];
          sent = true;
        },
      });
      if (!accepted?.generation_id && !accepted?.request_id) throw new Error('order_unreadable');
      if (windowOpen.current) forget(order);
      return accepted;
    } catch (error) {
      if (!sent) {
        if (error !== NOT_SENT) setNotSent('app.projects.sessionChanged');
        return null;
      }
      const now = read(id);
      if (now?.quoteId !== order.quoteId) return settledElsewhere(now);
      if (now.repeated ? DEAD_PRICE.has(error.code) : turnedDown(error)) { forget(order); throw error; }
      setLost(now);
      return null;
    }
  }

  return { lost, notSent, notice, send, startOver: () => forget(lost) };
}
