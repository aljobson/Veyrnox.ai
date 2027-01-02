'use client';

import { useEffect, useRef, useState } from 'react';
import { getStoredUserId } from '../../../lib/authClient';
import { MUSIC_ORDER_WORDS } from '../../_lib/chatLocal';
import { gatewayFetch } from '../../_lib/gateway';

const ORDER = 'veyrnox_music_order_v1:';

// The 503 answers that turn an order down. Any other server failure may come after the charge.
const REFUSALS_503 = new Set(['plan_unavailable', 'model_unavailable', 'format_unavailable', 'provider_admission_paused']);
// After a lost answer the first request may still be running, so only a price that can never be bought settles it.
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

/**
 * One paid order of one song tool. This browser keeps an order until the server turns it down or an open window has
 * shown it accepted, and a kept one (`lost`) comes before any new one. Its key is made from its price, so repeating it
 * never charges twice.
 */
export function useMusicOrder({ tool, songId, path, body }) {
  const id = `${getStoredUserId()}:${tool}:${songId}`;
  const [lost, setLost] = useState(() => read(id));
  const [unsaved, setUnsaved] = useState(false);
  const watched = useRef(true);
  useEffect(() => {
    watched.current = true;
    return () => { watched.current = false; };
  }, []);

  function forget(order) {
    if (read(id)?.quoteId === order.quoteId) {
      localStorage.removeItem(ORDER + id);
      localStorage.removeItem(MUSIC_ORDER_WORDS + id);
    }
    setLost(null);
  }

  /** Resolves to the accepted order, or to null when the notice says why there is none. Throws the server's refusal. */
  async function send(quote, text) {
    const order = lost || { quoteId: quote.quote_id, credits: quote.total_credits, text, at: Date.now() };
    let sent = false;
    setUnsaved(false);
    try {
      const accepted = await gatewayFetch(path, {
        method: 'POST',
        body: JSON.stringify({ ...body, quote_id: order.quoteId, idempotency_key: `${tool}.${order.quoteId}` }),
        // Checked and kept in the same step as the request leaves, so another window cannot slip in between.
        beforeSend() {
          const waiting = lost ? null : read(id);
          if (waiting) { setLost(waiting); throw NOT_SENT; }
          if (!lost) {
            try { keep(id, order); } catch { setUnsaved(true); throw NOT_SENT; }
          }
          sent = true;
        },
      });
      if (!accepted?.generation_id && !accepted?.request_id) throw new Error('order_unreadable');
      if (watched.current) forget(order);
      return accepted;
    } catch (error) {
      if (error === NOT_SENT) return null;
      if (lost ? DEAD_PRICE.has(error.code) : !sent || turnedDown(error)) { forget(order); throw error; }
      setLost({ ...order, unclear: Boolean(lost) });
      return null;
    }
  }

  return { lost, unsaved, send, startOver: () => forget(lost) };
}
