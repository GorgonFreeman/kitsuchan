import { OPS_URL } from './regionConfig.js';

export async function callOperation({ customerId, config, operation, ...payload }) {
  const res = await fetch(OPS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-wf-value': customerId,
      Authorization: `Bearer ${ await shopify.auth.idToken() }`,
    },
    body: JSON.stringify({ config, operation, ...payload }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const createBoard = (customerId, config, { boardName, colour, emoji }) =>
  callOperation({ customerId, config, operation: 'createBoard', boardName, colour, emoji });

export const editBoard = (customerId, config, { boardId, boardName, colour, emoji }) =>
  callOperation({ customerId, config, operation: 'editBoard', boardId, boardName, colour, emoji });

export const deleteBoard = (customerId, config, boardId) =>
  callOperation({ customerId, config, operation: 'deleteBoard', boardId });

export const addItems = (customerId, config, boardId, productIds) =>
  callOperation({
    customerId,
    config,
    operation: 'add',
    boardId,
    items: productIds.map(productId => ({ productId })),
  });

export const removeItems = (customerId, config, boardId, productIds) =>
  callOperation({
    customerId,
    config,
    operation: 'remove',
    boardId,
    items: productIds.map(productId => ({ productId })),
  });

export const removeItem = (customerId, config, boardId, productId) =>
  callOperation({ customerId, config, operation: 'remove', boardId, items: [{ productId }] });

export const removeAllItems = (customerId, config, productId) =>
  callOperation({ customerId, config, operation: 'removeAllItems', items: [{ productId }] });
